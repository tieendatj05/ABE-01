package com.medabe.storage.research;

import com.medabe.storage.agent.AgentAdmin;
import com.medabe.storage.service.AuditService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Man hinh "Agent" cua tai khoan Quan tri: xem agent/su co/de xuat, duyet hoac tu choi, tat agent, dung khan cap. Can user.manage (+ MFA khi bat). */
@RestController
@ConditionalOnProperty(prefix = "medabe.research", name = "enabled", havingValue = "true")
public class ResearchAgentController {
    private final AgentAdmin admin;
    private final PolicyService policy;
    private final AuditService audit;

    public ResearchAgentController(AgentAdmin admin, PolicyService policy, AuditService audit) { this.admin = admin; this.policy = policy; this.audit = audit; }

    private String require(HttpServletRequest req) {
        IdentityService.Principal p = ResearchAuthController.who(req);
        PolicyService.Decision d = policy.decidePermission(ResearchAuthController.subject(p), "user.manage");
        if (!d.permit()) {
            audit.log(p.user().userId, "v2.decision", "deny action=user.manage reason=" + d.reason() + " zone=" + p.zone() + " policy=" + d.policyVersion());
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, d.reason());
        }
        return p.user().userId;
    }

    @GetMapping("/api/v2/admin/agents")
    public Map<String, Object> status(HttpServletRequest req) { require(req); return admin.status(); }

    @GetMapping("/api/v2/admin/agents/report")
    public Map<String, Object> report(HttpServletRequest req) { require(req); return admin.report(); }

    @GetMapping("/api/v2/admin/agents/log/{id}")
    public Map<String, Object> log(HttpServletRequest req, @PathVariable long id) { require(req); return admin.logEntry(id); }

    @PutMapping("/api/v2/admin/agents/{agent}")
    public Map<String, Object> toggle(HttpServletRequest req, @PathVariable String agent, @RequestBody AgentAdmin.ToggleIn in) {
        String actor = require(req);
        return admin.toggle(agent, in, actor);
    }

    @PostMapping("/api/v2/admin/agents/stop")
    public Map<String, Object> stop(HttpServletRequest req, @RequestBody AgentAdmin.StopIn in) {
        String actor = require(req);
        return admin.stop(in, actor);
    }

    @PostMapping("/api/v2/admin/agents/proposals/{id}/approve")
    public Map<String, Object> approve(HttpServletRequest req, @PathVariable long id, @RequestBody AgentAdmin.NoteIn in) {
        String actor = require(req);
        return admin.approve(id, in, actor);
    }

    @PostMapping("/api/v2/admin/agents/proposals/{id}/reject")
    public Map<String, Object> reject(HttpServletRequest req, @PathVariable long id, @RequestBody AgentAdmin.NoteIn in) {
        String actor = require(req);
        return admin.reject(id, in, actor);
    }

    @PostMapping("/api/v2/admin/agents/incidents/{id}/analyze")
    public Map<String, Object> analyze(HttpServletRequest req, @PathVariable long id) {
        String actor = require(req);
        return admin.analyze(id, actor);
    }

    @PostMapping("/api/v2/admin/agents/incidents/{id}/close")
    public Map<String, Object> close(HttpServletRequest req, @PathVariable long id, @RequestBody AgentAdmin.NoteIn in) {
        String actor = require(req);
        return admin.close(id, in, actor);
    }
}
