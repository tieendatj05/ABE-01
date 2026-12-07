package com.medabe.storage.research;

import com.medabe.storage.guard.GuardAdmin;
import com.medabe.storage.service.AuditService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Man hinh "Bao ve web" cua tai khoan Quan tri: xem IP bi khoa/tan cong gan day, mo khoa, gui thu canh bao. Can quyen user.manage (+ MFA khi bat). */
@RestController
@ConditionalOnProperty(prefix = "medabe.research", name = "enabled", havingValue = "true")
public class ResearchGuardController {
    private final GuardAdmin admin;
    private final PolicyService policy;
    private final AuditService audit;

    public ResearchGuardController(GuardAdmin admin, PolicyService policy, AuditService audit) { this.admin = admin; this.policy = policy; this.audit = audit; }

    private IdentityService.Principal require(HttpServletRequest req) {
        IdentityService.Principal p = ResearchAuthController.who(req);
        PolicyService.Decision d = policy.decidePermission(ResearchAuthController.subject(p), "user.manage");
        if (!d.permit()) {
            audit.log(p.user().userId, "v2.decision", "deny action=user.manage reason=" + d.reason() + " zone=" + p.zone() + " policy=" + d.policyVersion());
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, d.reason());
        }
        return p;
    }

    @GetMapping("/api/v2/admin/guard")
    public Map<String, Object> status(HttpServletRequest req) { require(req); return admin.status(); }

    @PostMapping("/api/v2/admin/guard/unblock")
    public Map<String, Object> unblock(HttpServletRequest req, @RequestBody GuardAdmin.UnblockIn in) { return admin.unblock(in, require(req).user().userId); }

    @PostMapping("/api/v2/admin/guard/test-alert")
    public Map<String, Object> testAlert(HttpServletRequest req) { return admin.testAlert(require(req).user().userId); }
}
