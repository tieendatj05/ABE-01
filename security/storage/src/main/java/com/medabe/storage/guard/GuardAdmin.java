package com.medabe.storage.guard;

import com.medabe.storage.domain.SecurityEvent;
import com.medabe.storage.service.AuditService;
import com.medabe.storage.service.EventService;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/** Thao tac quan tri agent web, dung chung cho duong vao token (WebGuardController) va duong vao theo phien tai khoan. Nguoi goi PHAI da kiem quyen. */
@Component
public class GuardAdmin {
    public record UnblockIn(String ip) {}

    private final WebGuardService guard;
    private final AlertNotifier notifier;
    private final AuditService audit;

    public GuardAdmin(WebGuardService guard, AlertNotifier notifier, AuditService audit) { this.guard = guard; this.notifier = notifier; this.audit = audit; }

    /** Phat hien/khoa vao NHAT KY co chuoi bam de man "Canh bao" cua quan tri bao do va bat thong bao trong ung dung. */
    @EventListener
    public void toAuditLog(EventService.SecurityEventRecorded ev) {
        SecurityEvent e = ev.event();
        String action = "WEB_IP_BLOCKED".equals(e.type) ? "v2.web.block"
                : "WEB_ATTACK".equals(e.type) ? ("CRITICAL".equals(e.severity) ? "v2.web.attack.high" : "v2.web.attack") : null;
        if (action == null) return;
        audit.log("web-guard", action, e.detail.startsWith("ip=") ? e.detail : "ip=" + e.subject + " " + e.detail);
    }

    public Map<String, Object> status() {
        Map<String, Object> m = new LinkedHashMap<>(guard.status());
        m.put("channels", notifier.channels());
        return m;
    }

    public Map<String, Object> unblock(UnblockIn in, String actor) {
        if (in == null || in.ip() == null || !in.ip().matches("[0-9a-fA-F:.]{3,45}")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "ip sai");
        boolean done = guard.unblock(in.ip(), actor);
        audit.log(actor, "web-guard.unblock", in.ip());
        return Map.of("unblocked", done);
    }

    public Map<String, Object> testAlert(String actor) {
        audit.log(actor, "web-guard.test-alert", "gui thu canh bao");
        return Map.of("ketQua", notifier.test());
    }
}
