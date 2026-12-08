package com.medabe.storage.agent;

import com.medabe.storage.domain.AgentIncident;
import com.medabe.storage.domain.AgentRepos;
import com.medabe.storage.domain.Repos;
import com.medabe.storage.domain.SecurityEvent;
import com.medabe.storage.service.AuditService;
import com.medabe.storage.service.EventService;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * AGENT DIEU PHOI: nghe su kien an ninh va vai loai dong nhat ky, gom thanh SU CO (cung loai + cung doi tuong), bao khan voi su co moi
 * nghiem trong, va neu de xuat. Khong thay doi gi tren he thong.
 */
@Service
public class CoordinatorAgent {
    private static final Logger LOG = LoggerFactory.getLogger("medabe.agent");
    private static final Pattern WEB_BAN = Pattern.compile("\\(lần (\\d+)\\), quy tắc (\\S+)");

    /** alert = su co moi muc CRITICAL thi gui them canh bao (cac loai con lai da co canh bao tu su kien goc). */
    public enum Kind {
        TAN_CONG_WEB("Tấn công web", false),
        PHA_HOAI_KHOA("Nghi phá hoại khoá bệnh án", true),
        GIAI_MA_THAT_BAI("Không giải mã được bản ghi", false),
        DOC_BAT_THUONG("Đọc hồ sơ nhiều bất thường", true),
        KHOA_DANG_NHAP("Tài khoản bị khoá do nhập sai mật khẩu", false),
        NHIEU_YEU_CAU_MAT_KHAU("Dồn dập yêu cầu cấp lại mật khẩu", false),
        THIET_BI_BAT_THUONG("Thiết bị bất thường", false),
        NHAT_KY_BI_SUA("Nhật ký quản trị bị sửa hoặc xoá", false);

        public final String label;
        public final boolean alert;
        Kind(String label, boolean alert) { this.label = label; this.alert = alert; }
    }

    /** Su co MOI (agent phan tich nghe de giai thich). */
    public record IncidentOpened(long id) {}

    private final AgentGovernor governor;
    private final AgentRepos.Incidents incidents;
    private final ResponderAgent responder;
    private final EventService events;
    private final Repos.Kv kv;
    private final ApplicationEventPublisher publisher;
    private final Clock clock;

    public CoordinatorAgent(AgentGovernor governor, AgentRepos.Incidents incidents, ResponderAgent responder, EventService events, Repos.Kv kv,
                            ApplicationEventPublisher publisher, Clock clock) {
        this.governor = governor; this.incidents = incidents; this.responder = responder; this.events = events; this.kv = kv;
        this.publisher = publisher; this.clock = clock;
    }

    /** Ghi nhan mot dau hieu. `evidence` chi gom chu do chuong trinh sinh ra (khong chua noi dung nguoi dung nhap). */
    public synchronized AgentIncident report(AgentDef by, Kind kind, String subject, String suspect, String severity, String evidence) {
        if (!governor.enabled(by)) return null;
        Instant now = Instant.now(clock);
        String line = now.truncatedTo(ChronoUnit.SECONDS) + " " + evidence;
        AgentIncident i = incidents.findFirstByKindAndSubjectAndStatusOrderByIdDesc(kind.name(), subject, "MO").orElse(null);
        if (i != null) {
            i.hits++; i.updatedAt = now;
            String all = i.evidence + "\n" + line;
            i.evidence = all.length() > 8000 ? all.substring(all.length() - 8000) : all;
            if (suspect != null && !suspect.isBlank()) i.suspect = suspect;
            if ("CRITICAL".equals(severity)) i.severity = severity;
            return incidents.save(i);
        }
        if (governor.allow(by, Capability.TAO_SU_CO, kind.name() + " " + subject, null, null) == null) return null;
        i = new AgentIncident();
        i.createdAt = now; i.updatedAt = now; i.kind = kind.name(); i.subject = subject; i.suspect = suspect;
        i.severity = severity; i.status = "MO"; i.hits = 1; i.title = kind.label; i.evidence = line;
        i = incidents.save(i);
        if (kind.alert && "CRITICAL".equals(severity) && governor.refusal(AgentDef.DIEU_PHOI, Capability.GUI_CANH_BAO) == null)
            events.record("agent", "INCIDENT_" + kind.name(), "CRITICAL", "Sự cố #" + i.id + ": " + kind.label, "INC-" + i.id, null);
        publisher.publishEvent(new IncidentOpened(i.id));
        return i;
    }

    @EventListener
    public void onSecurity(EventService.SecurityEventRecorded ev) {
        try { handle(ev.event()); }
        catch (RuntimeException e) { LOG.warn("Agent dieu phoi loi khi xu ly su kien: {}", e.toString()); }      // loi cua agent khong duoc lam hong yeu cau dang chay
    }

    private void handle(SecurityEvent e) {
        switch (String.valueOf(e.type)) {
            case "WEB_IP_BLOCKED" -> {
                if (e.subject == null) return;
                Matcher m = WEB_BAN.matcher(e.detail);
                boolean parsed = m.find();
                int times = parsed ? Integer.parseInt(m.group(1)) : 1;
                String rule = parsed ? m.group(2) : "giao-dien-web";
                var i = report(AgentDef.DIEU_PHOI, Kind.TAN_CONG_WEB, e.subject, null, "WARN", "địa chỉ bị khoá, quy tắc " + rule + ", lần " + times);
                if (i != null && (times >= 2 || i.hits >= 3))
                    responder.propose(AgentDef.DIEU_PHOI, i.id, ResponderAgent.Action.CHAN_IP_7_NGAY, e.subject, "Địa chỉ tấn công lặp lại (lần " + Math.max(times, i.hits) + ")");
            }
            case "DEVICE_LOCKED", "AGENT_ACCESS_DENIED_BURST", "AGENT_BREAK_GLASS_ABUSE", "AGENT_DUPLICATE_HARDWARE_BURST" ->
                report(AgentDef.DIEU_PHOI, Kind.THIET_BI_BAT_THUONG, e.deviceGid != null ? e.deviceGid : String.valueOf(e.subject), null, "WARN", "agent thiết bị đã khoá: " + e.type);
            case "AGENT_AUDIT_TAMPERED" -> {
                var i = report(AgentDef.DIEU_PHOI, Kind.NHAT_KY_BI_SUA, "audit", null, "CRITICAL", "chuỗi băm nhật ký quản trị không toàn vẹn");
                if (i != null && kv.findById("research.remote.enabled").map(v -> "true".equals(v.v)).orElse(false))
                    responder.propose(AgentDef.DIEU_PHOI, i.id, ResponderAgent.Action.TAT_TRUY_CAP_TU_XA, "remote", "Nhật ký bị can thiệp trong khi đang mở truy cập từ xa");
            }
            default -> { /* khong gom */ }
        }
    }

    @EventListener
    public void onAudit(AuditService.AuditRecorded a) {
        try {
            switch (a.action()) {
                case "v2.login.lock" -> report(AgentDef.DIEU_PHOI, Kind.KHOA_DANG_NHAP, a.actor(), null, "WARN", "tài khoản bị khoá tạm do nhập sai mật khẩu nhiều lần");
                case "v2.password-request.flood" -> report(AgentDef.DIEU_PHOI, Kind.NHIEU_YEU_CAU_MAT_KHAU, "password-requests", null, "WARN", "quá nhiều yêu cầu cấp lại mật khẩu đang mở");
                case "v2.giamsat.anomaly" -> {
                    var i = report(AgentDef.DIEU_PHOI, Kind.DOC_BAT_THUONG, a.actor(), a.actor(), "CRITICAL", "đọc hồ sơ vượt mức bình thường trong 10 phút");
                    if (i != null) responder.propose(AgentDef.DIEU_PHOI, i.id, ResponderAgent.Action.HAN_CHE_TAI_KHOAN, a.actor(), "Đọc hồ sơ nhiều bất thường (cần xác minh trước khi duyệt)");
                }
                default -> { /* khong theo doi */ }
            }
        } catch (RuntimeException e) { LOG.warn("Agent dieu phoi loi khi xu ly nhat ky: {}", e.toString()); }
    }
}
