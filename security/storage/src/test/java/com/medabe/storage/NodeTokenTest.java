package com.medabe.storage;
import static org.junit.jupiter.api.Assertions.*;
import com.medabe.storage.web.Auth;
import org.junit.jupiter.api.Test;
class NodeTokenTest {
 /** Vector chung voi security/src/authority/node-token.ts: HMAC-SHA256(key = token dich vu, "medabe/node-token/v1|" + org). */
 @Test void matchesTypeScriptDerivation() {
  assertEquals("9b95e46ea1918b87bff0d985e3f319ada8709c1377c02f25797389785a10d246", Auth.nodeToken("service-token-demo", "SoYTe"));
  assertEquals("4e8e82b120c975f2fe5b95c38be518671b55657cdf54e7e9a6f38c0531020948", Auth.nodeToken("service-token-demo", "BenhVien"));
 }
 @Test void differentOrgsGetDifferentTokens() {
  assertNotEquals(Auth.nodeToken("s", "SoYTe"), Auth.nodeToken("s", "BenhVien"));
  assertNotEquals(Auth.nodeToken("s", "SoYTe"), Auth.nodeToken("t", "SoYTe"));
 }
}
