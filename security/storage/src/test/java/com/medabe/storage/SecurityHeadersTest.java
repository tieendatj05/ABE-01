package com.medabe.storage;
import static org.junit.jupiter.api.Assertions.*;
import com.medabe.storage.web.LanAccessFilter;
import com.medabe.storage.web.SecurityHeadersFilter;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.core.annotation.Order;
class SecurityHeadersTest {
 @Test void everyResponseCarriesNoStoreAndAntiSniffingHeaders() throws Exception {
  var res = new MockHttpServletResponse();
  new SecurityHeadersFilter().doFilter(new MockHttpServletRequest("GET", "/api/records"), res, new MockFilterChain());
  assertEquals("no-store", res.getHeader("Cache-Control"));
  assertEquals("nosniff", res.getHeader("X-Content-Type-Options"));
  assertEquals("DENY", res.getHeader("X-Frame-Options"));
  assertEquals("no-referrer", res.getHeader("Referrer-Policy"));
  assertTrue(res.getHeader("Content-Security-Policy").contains("frame-ancestors 'none'"));
 }
 @Test void noHstsBecauseItWouldBreakHttpLoopbackUiOnTheSameHostName() throws Exception {
  var req = new MockHttpServletRequest("GET", "/api/config"); req.setSecure(true); req.setScheme("https");
  var res = new MockHttpServletResponse();
  new SecurityHeadersFilter().doFilter(req, res, new MockFilterChain());
  assertNull(res.getHeader("Strict-Transport-Security"));
 }
 @Test void blockedRequestsAreAlsoCoveredBecauseHeadersRunBeforeTheNetworkFilter() throws Exception {
  assertTrue(SecurityHeadersFilter.class.getAnnotation(Order.class).value() < LanAccessFilter.class.getAnnotation(Order.class).value());
  var req = new MockHttpServletRequest(); req.setRemoteAddr("203.0.113.9");
  var res = new MockHttpServletResponse();
  var lan = new LanAccessFilter();
  new SecurityHeadersFilter().doFilter(req, res, (q, s) -> lan.doFilter(q, s, (a, b) -> fail("external peer reached API")));
  assertEquals(403, res.getStatus());
  assertEquals("no-store", res.getHeader("Cache-Control"));
 }
}
