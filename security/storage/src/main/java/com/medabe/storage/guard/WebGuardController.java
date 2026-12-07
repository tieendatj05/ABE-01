package com.medabe.storage.guard;

import com.medabe.storage.web.Auth;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Quan tri agent chong tan cong web bang token quan tri (X-Admin-Token). Duong vao theo phien tai khoan: research/ResearchGuardController. */
@RestController
public class WebGuardController {
    private final GuardAdmin admin;
    private final Auth auth;

    public WebGuardController(GuardAdmin admin, Auth auth) { this.admin = admin; this.auth = auth; }

    @GetMapping("/api/admin/guard")
    public Map<String, Object> status(HttpServletRequest req) { auth.admin(req); return admin.status(); }

    @PostMapping("/api/admin/guard/unblock")
    public Map<String, Object> unblock(HttpServletRequest req, @RequestBody GuardAdmin.UnblockIn in) { auth.admin(req); return admin.unblock(in, "admin"); }

    @PostMapping("/api/admin/guard/test-alert")
    public Map<String, Object> testAlert(HttpServletRequest req) { auth.admin(req); return admin.testAlert("admin"); }
}
