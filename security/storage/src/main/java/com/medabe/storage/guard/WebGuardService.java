package com.medabe.storage.guard;

import com.medabe.storage.domain.SecurityEvent;
import com.medabe.storage.service.EventService;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Collectors;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * AGENT CHONG TAN CONG WEB: PHAT HIEN -> QUYET DINH -> BAO VE, chay trong may chu, khong goi AI/dich vu ngoai.
 *  - Phat hien theo CHU KY (AttackRules: SQLi, XSS, duyet thu muc, chen lenh, Log4Shell, Spring4Shell, do tim, cong cu quet...)
 *  - Phat hien theo HANH VI tren tung IP: ban qua nhanh (flood), do mat khau, bi tu choi don dap, quet duong dan (404).
 *  - Bao ve: tu choi yeu cau; khoa IP tam thoi, tang dan khi tai pham (15 phut -> 60 phut -> 24 gio).
 *  - Moi phat hien thanh su kien an ninh (WEB_ATTACK / WEB_IP_BLOCKED); AlertNotifier bao khan cho nguoi van hanh.
 * Khong khoa loopback (tru khi bat banLoopback), danh sach cho phep, va thanh phan noi bo co token hop le: tranh tu lam sap he thong.
 * Lenh khoa duoc luu xuong CSDL (khoi dong lai khong lam ke tan cong duoc tha). Cau dao: khoa qua nhieu IP trong 10 phut thi ngung khoa them
 * (tranh tu khoa ca don vi khi nhan nham hoac bi gia mao hang loat). Dung khan cap / tat agent: chi ghi nhan va go moi lenh khoa.
 */
@Service
public class WebGuardService {
    private static final int MAX_TRACKED = 20_000;
    private static final long EVENT_THROTTLE_MS = 60_000;

    public record Ban(String ip, String rule, Instant since, Instant until, int times) {}
    private record Seen(Instant ts, String ip, String rule, String request, String action) {}

    private final GuardProps props;
    private final EventService events;
    private final Clock clock;
    private final AttackRules rules = AttackRules.load();
    private final Set<String> allow;

    private final Map<String, Ban> bans = new ConcurrentHashMap<>();
    private final Map<String, Integer> banCount = new ConcurrentHashMap<>();
    private final Map<String, Deque<Long>> windows = new ConcurrentHashMap<>();
    private final Map<String, Long> lastEvent = new ConcurrentHashMap<>();
    private final Deque<Seen> recent = new ArrayDeque<>();
    private final Map<String, AtomicLong> byRule = new ConcurrentHashMap<>();
    private final AtomicLong blockedRequests = new AtomicLong();
    private volatile boolean paused;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.medabe.storage.domain.AgentRepos.Bans store;
    @org.springframework.beans.factory.annotation.Value("${medabe.guard.max-bans-per-10min:50}")
    private int maxBansPer10Min = 50;

    public WebGuardService(GuardProps props, EventService events, Clock clock) {
        this.props = props; this.events = events; this.clock = clock;
        this.allow = props.allow() == null ? Set.of()
                : Arrays.stream(props.allow().split(",")).map(String::trim).filter(s -> !s.isEmpty()).collect(Collectors.toUnmodifiableSet());
    }

    public boolean enabled() { return !props.off(); }
    public boolean blocking() { return !props.off() && !props.monitorOnly() && !paused; }

    /** Nap lai lenh khoa con hieu luc (va so lan tai pham) tu CSDL. */
    @jakarta.annotation.PostConstruct
    void restoreBans() {
        if (store == null) return;
        Instant now = Instant.now(clock);
        for (var row : store.findAll()) {
            if (row.untilAt.isBefore(now.minus(Duration.ofDays(7)))) { store.delete(row); continue; }
            banCount.put(row.ip, row.banTimes);
            if (row.untilAt.isAfter(now)) bans.put(row.ip, new Ban(row.ip, row.rule, row.sinceAt, row.untilAt, row.banTimes));
        }
    }

    private void persist(Ban b) {
        if (store == null) return;
        var row = new com.medabe.storage.domain.WebBan();
        row.ip = b.ip(); row.rule = b.rule(); row.sinceAt = b.since(); row.untilAt = b.until(); row.banTimes = b.times();
        store.save(row);
    }

    private void forget(String ip) { if (store != null && store.existsById(ip)) store.deleteById(ip); }

    /** Dung khan cap / tat agent web: chi ghi nhan, va go moi lenh khoa dang co. */
    @EventListener
    public void onAgentState(com.medabe.storage.agent.AgentGovernor.AgentStateChanged s) {
        paused = !s.webGuardActive();
        if (!paused) return;
        for (String ip : List.copyOf(bans.keySet())) { bans.remove(ip); forget(ip); }
        banCount.clear();
    }

    /** Khoa theo lenh DA DUOC DUYET (thoi han tuy chon). false neu dia chi nay khong duoc phep khoa. */
    public boolean banFor(String ip, String rule, Duration duration, String actor) {
        if (!bannable(ip, false)) return false;
        int times = banCount.merge(ip, 1, Integer::sum);
        Instant now = Instant.now(clock);
        Ban b = new Ban(ip, rule, now, now.plus(duration), times);
        bans.put(ip, b);
        persist(b);
        events.record(actor, "WEB_IP_BLOCKED_MANUAL", "INFO", "Khoá " + ip + " trong " + duration.toHours() + " giờ theo lệnh đã duyệt", ip, null);
        return true;
    }

    /** Cau dao: qua nhieu IP bi khoa trong 10 phut. */
    private boolean breakerOpen() {
        if (hits("global|bans", 600) <= maxBansPer10Min) return false;
        Long last = lastEvent.get("breaker");
        long now = clock.millis();
        if (last == null || now - last > 600_000L) {
            lastEvent.put("breaker", now);
            events.record("web-guard", "WEB_GUARD_BREAKER", "CRITICAL", "Đã khoá hơn " + maxBansPer10Min + " địa chỉ trong 10 phút: tạm ngừng khoá thêm, chỉ từ chối yêu cầu độc hại", null, null);
        }
        return true;
    }

    static boolean loopback(String ip) {
        String a = ip == null ? "" : ip.replaceFirst("^::ffff:", "");
        return a.equals("::1") || a.equals("0:0:0:0:0:0:0:1") || a.startsWith("127.");
    }

    private boolean bannable(String ip, boolean trusted) {
        return !trusted && ip != null && !allow.contains(ip) && (props.banLoopback() || !loopback(ip));
    }

    /** So giay con bi khoa, 0 = khong bi khoa. */
    public long blockedSeconds(String ip) {
        Ban b = bans.get(ip);
        if (b == null) return 0;
        long left = b.until().getEpochSecond() - Instant.now(clock).getEpochSecond();
        if (left <= 0) { bans.remove(ip, b); return 0; }
        return left;
    }

    public void countBlocked() { blockedRequests.incrementAndGet(); }

    /** Kiem tra chu ky truoc khi xu ly. Tra ve true neu yeu cau phai bi tu choi. */
    public boolean inspect(String ip, AttackRules.Input in, boolean trusted) {
        if (!enabled()) return false;
        var hit = rules.match(in);
        if (hit.isPresent()) {
            AttackRules.Rule r = hit.get();
            String request = describe(in);
            remember(ip, r.id(), request, blocking() ? "CHẶN" : "CHỈ GHI");
            // Khoa TRUOC roi moi ghi su kien phat hien: canh bao khan di ra la "da KHOA" (vua bao vua cho biet da xu ly).
            if (bannable(ip, trusted) && blocking() && (r.high() || hits("strike|" + ip, 600) >= 3)) ban(ip, r.id());
            record(ip, "WEB_ATTACK", r.high() ? "CRITICAL" : "WARN", r.id(), r.name() + " | " + request);
            return blocking();
        }
        // Hanh vi: ban qua nhanh
        if (!trusted && bannable(ip, false) && hits("req|" + ip, props.floodWindowSeconds()) > props.floodRequests()) {
            behaviour(ip, "FLOOD", "Gửi quá nhanh: hơn " + props.floodRequests() + " yêu cầu trong " + props.floodWindowSeconds() + " giây");
            return blocking();
        }
        return false;
    }

    /**
     * Kiem chu trong THAN yeu cau (chi cac truong nguoi dung go). Muc nghi ngo la VUA (van ban tu do de nham): tu choi, lap lai 3 lan moi khoa;
     * rieng chuoi khai thac JNDI/Spring thi khoa ngay.
     */
    public boolean inspectBody(String ip, String method, String path, Map<String, String> fields, boolean trusted) {
        if (!enabled()) return false;
        for (var f : fields.entrySet()) {
            var hit = rules.matchText(f.getValue());
            if (hit.isEmpty()) continue;
            AttackRules.Rule r = hit.get();
            String request = describe(new AttackRules.Input(method, path, null, null, List.of())) + " (trường " + f.getKey() + ")";
            remember(ip, r.id(), request, blocking() ? "CHẶN" : "CHỈ GHI");
            if (bannable(ip, trusted) && blocking() && (r.high() || hits("strike|" + ip, 600) >= 3)) ban(ip, r.id());
            record(ip, "WEB_ATTACK", r.high() ? "CRITICAL" : "WARN", r.id(), r.name() + " | " + request);
            return blocking();
        }
        return false;
    }

    /** Goi sau khi yeu cau duoc xu ly xong: dem phan hoi that bai de nhan ra do mat khau/quet. */
    public void observe(String ip, String path, int status, boolean trusted) {
        if (!enabled() || !bannable(ip, trusted)) return;
        boolean login = path.startsWith("/api/v2/auth/") || path.equals("/api/register");
        if (login && (status == 401 || status == 429) && hits("login|" + ip, props.loginFailWindowSeconds()) >= props.loginFailThreshold())
            behaviour(ip, "DO_MAT_KHAU", props.loginFailThreshold() + " lần đăng nhập thất bại trong " + props.loginFailWindowSeconds() + " giây");
        else if ((status == 401 || status == 403) && hits("denied|" + ip, props.deniedWindowSeconds()) >= props.deniedThreshold())
            behaviour(ip, "BI_TU_CHOI_DON_DAP", props.deniedThreshold() + " yêu cầu bị từ chối trong " + props.deniedWindowSeconds() + " giây");
        else if (status == 404 && hits("nf|" + ip, props.notFoundWindowSeconds()) >= props.notFoundThreshold())
            behaviour(ip, "QUET_DUONG_DAN", props.notFoundThreshold() + " đường dẫn không tồn tại trong " + props.notFoundWindowSeconds() + " giây");
    }

    private void behaviour(String ip, String rule, String why) {
        if (bans.containsKey(ip)) return;
        remember(ip, rule, why, blocking() ? "KHOÁ IP" : "CHỈ GHI");
        if (blocking()) ban(ip, rule);
        record(ip, "WEB_ATTACK", "CRITICAL", rule, why);
    }

    public Ban ban(String ip, String rule) {
        Ban existing = bans.get(ip);
        if (existing != null && existing.until().isAfter(Instant.now(clock))) return existing;
        if (!blocking() || bans.size() >= MAX_TRACKED || breakerOpen()) return null;
        Ban b = put(ip, rule);
        long minutes = Duration.between(b.since(), b.until()).toMinutes();
        int times = b.times();
        events.record("web-guard", "WEB_IP_BLOCKED", "CRITICAL", "Khoá " + ip + " trong " + minutes + " phút (lần " + times + "), quy tắc " + rule, ip, null);
        return b;
    }

    /** Thoi han tang dan khi tai pham: banMinutes -> x4 -> 24 gio. */
    private Ban put(String ip, String rule) {
        int times = banCount.merge(ip, 1, Integer::sum);
        long minutes = times == 1 ? props.banMinutes() : times == 2 ? props.banMinutes() * 4L : 24 * 60L;
        Instant now = Instant.now(clock);
        Ban b = new Ban(ip, rule, now, now.plusSeconds(minutes * 60), times);
        bans.put(ip, b);
        persist(b);
        return b;
    }

    public boolean unblock(String ip, String actor) {
        boolean had = bans.remove(ip) != null;
        banCount.remove(ip);
        forget(ip);
        windows.keySet().removeIf(k -> k.endsWith("|" + ip));
        if (had) events.record(actor, "WEB_IP_UNBLOCKED", "INFO", "Mở khoá " + ip, ip, null);
        return had;
    }

    /** Tang giao dien web (Node) bao cao: chan o do thi API cung chan. Chi nguoi giu token dich vu moi gui duoc nguon "web:...". */
    @EventListener
    public void onExternal(EventService.SecurityEventRecorded ev) {
        SecurityEvent e = ev.event();
        if (!blocking() || e.source == null || !e.source.startsWith("web:") || !"WEB_IP_BLOCKED".equals(e.type)) return;
        if (e.subject != null && e.subject.matches("[0-9a-fA-F:.]{3,45}") && bannable(e.subject, false) && blockedSeconds(e.subject) == 0 && bans.size() < MAX_TRACKED)
            put(e.subject, "BAO_TU_" + e.source.substring(4).toUpperCase(Locale.ROOT));
    }

    private int hits(String key, int windowSeconds) {
        if (windows.size() >= MAX_TRACKED) windows.clear();
        long now = clock.millis();
        Deque<Long> q = windows.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (q) {
            q.addLast(now);
            while (!q.isEmpty() && q.peekFirst() < now - windowSeconds * 1000L) q.removeFirst();
            while (q.size() > 5000) q.removeFirst();
            return q.size();
        }
    }

    /** Su kien an ninh co gioi han tan suat (mot IP + mot quy tac toi da 1 lan/phut) de ke tan cong khong lam ngap CSDL. */
    private void record(String ip, String type, String severity, String rule, String detail) {
        byRule.computeIfAbsent(rule, k -> new AtomicLong()).incrementAndGet();
        if (lastEvent.size() >= MAX_TRACKED) lastEvent.clear();
        long now = clock.millis();
        Long last = lastEvent.get(ip + "|" + rule);
        if (last != null && now - last < EVENT_THROTTLE_MS) return;
        lastEvent.put(ip + "|" + rule, now);
        events.record("web-guard", type, severity, "ip=" + ip + " quy-tac=" + rule + " | " + detail, ip, null);
    }

    private void remember(String ip, String rule, String request, String action) {
        synchronized (recent) {
            recent.addFirst(new Seen(Instant.now(clock), ip, rule, request, action));
            while (recent.size() > 200) recent.removeLast();
        }
    }

    private static String describe(AttackRules.Input in) {
        String s = in.method() + " " + in.path() + (in.query() == null ? "" : "?" + in.query());
        s = s.replaceAll("[\\p{Cntrl}]", " ");
        return s.length() > 200 ? s.substring(0, 200) + "…" : s;
    }

    public Map<String, Object> status() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("mode", props.off() ? "off" : blocking() ? "block" : "monitor");
        m.put("paused", paused);
        m.put("blockedRequests", blockedRequests.get());
        List<Map<String, Object>> list = new ArrayList<>();
        for (Ban b : bans.values()) {
            if (blockedSeconds(b.ip()) <= 0) continue;
            list.add(Map.of("ip", b.ip(), "rule", b.rule(), "since", b.since().toString(), "until", b.until().toString(), "times", b.times()));
        }
        m.put("bans", list);
        Map<String, Long> counts = new LinkedHashMap<>();
        byRule.forEach((k, v) -> counts.put(k, v.get()));
        m.put("byRule", counts);
        synchronized (recent) {
            m.put("recent", recent.stream().limit(50)
                    .map(s -> Map.of("ts", s.ts().toString(), "ip", s.ip(), "rule", s.rule(), "request", s.request(), "action", s.action())).toList());
        }
        return m;
    }
}
