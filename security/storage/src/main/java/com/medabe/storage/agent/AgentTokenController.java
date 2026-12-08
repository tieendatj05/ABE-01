package com.medabe.storage.agent;

import com.medabe.storage.web.Auth;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Duong vao bang token quan tri cho cong cu tren may chu: lay bao cao agent va DUNG KHAN CAP khi khong vao duoc giao dien.
 * Duyet de xuat KHONG co o day: phai la mot tai khoan Quan tri cu the (xem ResearchAgentController).
 */
@RestController
public class AgentTokenController {
    private final AgentAdmin admin;
    private final Auth auth;

    public AgentTokenController(AgentAdmin admin, Auth auth) { this.admin = admin; this.auth = auth; }

    @GetMapping("/api/admin/agents")
    public Map<String, Object> status(HttpServletRequest req) { auth.admin(req); return admin.status(); }

    @GetMapping("/api/admin/agents/report")
    public Map<String, Object> report(HttpServletRequest req) { auth.admin(req); return admin.report(); }

    @PostMapping("/api/admin/agents/stop")
    public Map<String, Object> stop(HttpServletRequest req, @RequestBody AgentAdmin.StopIn in) { auth.admin(req); return admin.stop(in, "admin-token"); }
}
