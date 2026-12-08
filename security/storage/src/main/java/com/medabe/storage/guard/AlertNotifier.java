package com.medabe.storage.guard;

import com.medabe.storage.domain.SecurityEvent;
import com.medabe.storage.service.EventService;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/**
 * THONG BAO KHAN CAP cho nguoi van hanh khi co su kien an ninh muc CRITICAL (agent web, agent thiet bi, cam bien mang...).
 * Kenh: nhat ky canh bao (luon co) + cua so tren may chu (Windows) + Telegram (toi dien thoai) + webhook (Slack/Discord).
 * Gui o luong rieng (khong lam cham yeu cau), chong spam (cung loai + cung nguon: 1 lan/cooldown, toi da N lan/gio, phan con lai duoc dem).
 * Noi dung gui RA NGOAI chi gom loai su kien, IP nguon, thoi diem — KHONG gui chi tiet su kien (co the chua ten thiet bi/nguoi dung/duong dan),
 * khong bao gio gui du lieu benh nhan. Chi tiet xem trong man hinh Quan tri.
 */
@Component
public class AlertNotifier {
    private static final Logger LOG = LoggerFactory.getLogger("medabe.alert");
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm:ss dd/MM/yyyy").withZone(ZoneId.of("Asia/Ho_Chi_Minh"));

    private final GuardProps props;
    private final ObjectMapper mapper;
    private final Clock clock;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final ThreadPoolExecutor worker = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, new LinkedBlockingQueue<>(100), r -> {
        Thread t = new Thread(r, "canh-bao"); t.setDaemon(true); return t;
    }, new ThreadPoolExecutor.DiscardPolicy());
    private final Map<String, Long> lastByKey = new ConcurrentHashMap<>();
    private final Deque<Long> sentTimes = new ArrayDeque<>();
    private int suppressed;

    public AlertNotifier(GuardProps props, ObjectMapper mapper, Clock clock) { this.props = props; this.mapper = mapper; this.clock = clock; }

    @PreDestroy
    void stop() { worker.shutdown(); }

    @EventListener
    public void onEvent(EventService.SecurityEventRecorded ev) {
        SecurityEvent e = ev.event();
        if (!"CRITICAL".equals(e.severity)) return;
        // Phat hien va khoa cung mot IP la MOT su co: gop chung de khong bao hai lan.
        // Nhieu de xuat don dap cung chi bao mot lan moi dot (phan con lai duoc dem).
        String key = (e.type != null && e.type.startsWith("WEB_") ? "WEB" : e.type) + "|" + (e.subject == null || "PROPOSAL_PENDING".equals(e.type) ? "" : e.subject);
        String extra = reserve(key);
        if (extra == null) return;
        String title = title(e.type);
        String outside = title + "\n" + (isIp(e.subject) ? "Nguồn: " + e.subject + "\n" : "") + "Lúc: " + TIME.format(e.ts) + extra
                + "\nXem chi tiết: Quản trị → " + (e.type != null && e.type.startsWith("WEB_") ? "Bảo vệ web." : "Agent.");
        String local = title + (isIp(e.subject) ? " (" + e.subject + ")" : "") + " — " + e.detail;
        worker.execute(() -> deliver(title, outside, local));
    }

    /** null = bi gop (chong spam); nguoc lai la ghi chu them ve so canh bao da gop. */
    synchronized String reserve(String key) {
        long now = clock.millis();
        Long last = lastByKey.get(key);
        while (!sentTimes.isEmpty() && sentTimes.peekFirst() < now - 3_600_000L) sentTimes.removeFirst();
        if ((last != null && now - last < props.alertCooldownMinutes() * 60_000L) || sentTimes.size() >= props.alertMaxPerHour()) { suppressed++; return null; }
        if (lastByKey.size() > 5000) lastByKey.clear();
        lastByKey.put(key, now);
        sentTimes.addLast(now);
        String extra = suppressed > 0 ? "\n(+" + suppressed + " cảnh báo khác đã được gộp)" : "";
        suppressed = 0;
        return extra;
    }

    private static boolean isIp(String s) { return s != null && s.matches("[0-9a-fA-F:.]{3,45}") && (s.indexOf('.') >= 0 || s.indexOf(':') >= 0); }

    static String title(String type) {
        if (type == null) return "Cảnh báo an ninh";
        return switch (type) {
            case "WEB_ATTACK" -> "🚨 Phát hiện TẤN CÔNG WEB";
            case "WEB_IP_BLOCKED" -> "⛔ Đã KHOÁ địa chỉ tấn công";
            case "DEVICE_LOCKED", "AGENT_ACCESS_DENIED_BURST", "AGENT_BREAK_GLASS_ABUSE", "AGENT_DUPLICATE_HARDWARE_BURST" -> "🔒 Agent đã khoá thiết bị bất thường";
            case "AGENT_AUDIT_TAMPERED" -> "🚨 Nhật ký quản trị bị sửa/xoá";
            case "NET_MITM_SUSPECT", "NET_ARP_SUSPECT" -> "⚠️ Nghi vấn nghe lén trong mạng (MITM/ARP)";
            case "PROPOSAL_PENDING" -> "📝 Agent có đề xuất đang CHỜ BẠN DUYỆT";
            case "INCIDENT_PHA_HOAI_KHOA" -> "🚨 Nghi PHÁ HOẠI khoá bệnh án";
            case "INCIDENT_DOC_BAT_THUONG" -> "⚠️ Một tài khoản đang đọc hồ sơ nhiều bất thường";
            case "AGENT_ACTION_SKIPPED" -> "⚠️ Agent phát hiện bất thường nhưng không tự xử lý";
            case "WEB_GUARD_BREAKER" -> "🚨 Quá nhiều địa chỉ tấn công: agent web ngừng khoá thêm";
            case "BREAK_GLASS" -> "⚠️ Phá-vỡ-kính cấp cứu vừa được kích hoạt";
            default -> "⚠️ Cảnh báo an ninh: " + type;
        };
    }

    /** Gui thu: tra ve danh sach kenh da thu va ket qua, de quan tri biet cau hinh co dung khong. */
    public List<Map<String, Object>> test() {
        return deliver("✅ MedABE: thử cảnh báo", "✅ MedABE: đây là cảnh báo THỬ, hệ thống báo động hoạt động.\nLúc: " + TIME.format(clock.instant()), "Cảnh báo thử từ màn hình Quản trị");
    }

    public Map<String, Object> channels() {
        return Map.of("popup", popupUsable(), "telegram", telegramConfigured(), "webhook", notBlank(props.webhook()));
    }

    private static boolean notBlank(String s) { return s != null && !s.isBlank(); }
    private boolean telegramConfigured() { return notBlank(props.telegramToken()) && notBlank(props.telegramChat()); }
    private boolean popupUsable() { return props.alertPopup() && System.getProperty("os.name", "").toLowerCase(Locale.ROOT).startsWith("windows"); }

    private List<Map<String, Object>> deliver(String title, String outside, String local) {
        List<Map<String, Object>> out = new ArrayList<>();
        out.add(result("nhatky", log(local)));
        if (telegramConfigured()) out.add(result("telegram", telegram(outside)));
        if (notBlank(props.webhook())) out.add(result("webhook", post(props.webhook(), "application/json", mapper.writeValueAsString(Map.of("text", outside, "content", outside)))));
        if (popupUsable()) out.add(result("popup", popup(title, local)));       // sau cung: kenh toi dien thoai di truoc
        return out;
    }

    private static Map<String, Object> result(String channel, String error) {
        return error == null ? Map.of("kenh", channel, "ok", true) : Map.of("kenh", channel, "ok", false, "loi", error);
    }

    private String log(String line) {
        LOG.error("[CANH BAO] {}", line);
        if (!notBlank(props.alertLog())) return null;
        try {
            Path p = Path.of(props.alertLog());
            if (p.getParent() != null) Files.createDirectories(p.getParent());
            Files.writeString(p, TIME.format(clock.instant()) + " " + line.replaceAll("[\\r\\n]+", " ") + "\n", StandardCharsets.UTF_8, StandardOpenOption.CREATE, StandardOpenOption.APPEND);
            return null;
        } catch (IOException e) { return e.getClass().getSimpleName(); }
    }

    private String telegram(String text) {
        String base = notBlank(props.telegramApi()) ? props.telegramApi() : "https://api.telegram.org";
        String body = "chat_id=" + URLEncoder.encode(props.telegramChat(), StandardCharsets.UTF_8) + "&text=" + URLEncoder.encode(text, StandardCharsets.UTF_8);
        return post(base + "/bot" + props.telegramToken() + "/sendMessage", "application/x-www-form-urlencoded", body);
    }

    /** Khong bao gio dua URL (co the chua token) vao thong bao loi. */
    private String post(String url, String contentType, String body) {
        try {
            var req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(8)).header("Content-Type", contentType)
                    .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8)).build();
            int status = http.send(req, HttpResponse.BodyHandlers.discarding()).statusCode();
            if (status / 100 == 2) return null;
            LOG.warn("Kenh canh bao tra ve HTTP {}", status);
            return "HTTP " + status;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return "bị ngắt";
        } catch (IOException | IllegalArgumentException e) {
            LOG.warn("Khong gui duoc canh bao: {}", e.getClass().getSimpleName());
            return e.getClass().getSimpleName();
        }
    }

    /** Thong bao + am thanh tren may chu. Van ban truyen qua BIEN MOI TRUONG, khong ghep vao lenh (du lieu do ke tan cong dua vao khong the thanh lenh). */
    private String popup(String title, String text) {
        String script = "Add-Type -AssemblyName System.Windows.Forms,System.Drawing;"
                + "$n=New-Object System.Windows.Forms.NotifyIcon;$n.Icon=[System.Drawing.SystemIcons]::Warning;$n.Visible=$true;"
                + "[System.Media.SystemSounds]::Hand.Play();"
                + "$n.ShowBalloonTip(15000,$env:MEDABE_ALERT_TITLE,$env:MEDABE_ALERT_TEXT,[System.Windows.Forms.ToolTipIcon]::Warning);"
                + "Start-Sleep -Seconds 8;$n.Dispose()";
        try {
            var pb = new ProcessBuilder("powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand",
                    Base64.getEncoder().encodeToString(script.getBytes(StandardCharsets.UTF_16LE)));
            pb.environment().put("MEDABE_ALERT_TITLE", title);
            pb.environment().put("MEDABE_ALERT_TEXT", text.length() > 240 ? text.substring(0, 240) : text);
            pb.redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD);
            // Khong cho cua so dong (tien trinh tu thoat sau vai giay): canh bao ke tiep khong phai xep hang. Chi cho 2 giay de bat loi khoi dong.
            Process p = pb.start();
            return !p.waitFor(2, TimeUnit.SECONDS) || p.exitValue() == 0 ? null : "mã thoát " + p.exitValue();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return "bị ngắt";
        } catch (IOException e) { return e.getClass().getSimpleName(); }
    }
}
