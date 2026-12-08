package com.medabe.storage.guard;

import com.medabe.storage.web.Auth;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Cua chan cua agent web: chay SAU tieu de bao mat va bo loc mang (nen getRemoteAddr da la IP khach that khi di qua cong tin cay)
 * va TRUOC moi xu ly nghiep vu. Yeu cau bi tu choi khong cham toi CSDL nghiep vu.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 2)
public class WebGuardFilter extends OncePerRequestFilter {
    private final WebGuardService guard;
    private final Auth auth;

    public WebGuardFilter(WebGuardService guard, Auth auth) { this.guard = guard; this.auth = auth; }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        if (!guard.enabled()) { chain.doFilter(req, res); return; }
        String ip = req.getRemoteAddr();
        // Thanh phan noi bo co token hop le (nut cap khoa, cong cu van hanh): van kiem chu ky nhung khong bao gio khoa IP cua chung.
        boolean trusted = auth.isService(req) || auth.nodeOrg(req) != null;

        long wait = trusted || !guard.blocking() ? 0 : guard.blockedSeconds(ip);
        if (wait > 0) { deny(res, "IP_BLOCKED", wait); return; }

        List<String> headers = new ArrayList<>();
        for (String name : Collections.list(req.getHeaderNames())) {
            if (name.equalsIgnoreCase("authorization") || name.toLowerCase().startsWith("x-") && name.toLowerCase().contains("token")) continue;   // khong dua bi mat vao bo so khop/nhat ky
            for (String v : Collections.list(req.getHeaders(name))) headers.add(v);
            if (headers.size() > 60) break;
        }
        if (guard.inspect(ip, new AttackRules.Input(req.getMethod(), req.getRequestURI(), req.getQueryString(), req.getHeader("User-Agent"), headers), trusted)) {
            deny(res, "REQUEST_BLOCKED", guard.blockedSeconds(ip));
            return;
        }
        // Than JSON nho: kiem cac truong nguoi dung go (ten, ly do, ghi chu...) roi phat lai nguyen ven.
        HttpServletRequest forward = req;
        if (!trusted && RequestBodyText.wanted(req)) {
            RequestBodyText.Read body = RequestBodyText.read(req);
            forward = body.request();
            if (guard.inspectBody(ip, req.getMethod(), req.getRequestURI(), body.fields(), false)) {
                deny(res, "REQUEST_BLOCKED", guard.blockedSeconds(ip));
                return;
            }
        }
        chain.doFilter(forward, res);
        guard.observe(ip, req.getRequestURI(), res.getStatus(), trusted);
    }

    private void deny(HttpServletResponse res, String code, long retryAfterSeconds) throws IOException {
        guard.countBlocked();
        res.setStatus(403);
        res.setContentType("application/json");
        res.setCharacterEncoding("UTF-8");
        res.setHeader("Access-Control-Allow-Origin", "*");      // de ung dung web doc duoc ly do thay vi bao "loi mang"
        if (retryAfterSeconds > 0) res.setHeader("Retry-After", String.valueOf(retryAfterSeconds));
        res.getWriter().write("{\"error\":\"" + code + "\",\"retryAfterSeconds\":" + retryAfterSeconds + "}");
    }
}
