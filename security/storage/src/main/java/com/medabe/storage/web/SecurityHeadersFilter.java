package com.medabe.storage.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Tieu de bao mat chuan cho MOI phan hoi cua API (ke ca 403 LAN_ONLY, vi chay truoc bo loc mang).
 * Phan hoi chua ho so y te/khoa: khong duoc cache o trinh duyet hay proxy trung gian ("no-store"); JSON khong bao gio duoc phep bi
 * trinh duyet doan thanh HTML/script ("nosniff", CSP "default-src 'none'"), khong duoc nhung vao khung (frame-ancestors/X-Frame-Options),
 * va khong lo dia chi trang goi ("Referrer-Policy").
 * CO Y KHONG dat Strict-Transport-Security: HSTS gan voi TEN MAY (khong gan cong), nen mot lan truy cap https://localhost:8443 se
 * khien trinh duyet ep http://localhost:<cong khac> (giao dien loopback cua may chu) sang HTTPS va lam hong chung.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class SecurityHeadersFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("X-Frame-Options", "DENY");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
        chain.doFilter(req, res);
    }
}
