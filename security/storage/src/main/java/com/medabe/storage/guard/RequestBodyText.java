package com.medabe.storage.guard;

import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.SequenceInputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Doc than JSON NHO de kiem cac truong nguoi dung go tay, roi PHAT LAI nguyen ven cho ung dung. Than lon (tai ban ma, anh) khong doc.
 * Chi lay cac truong chu: khong bao gio lay mat khau, khoa hay ban ma.
 */
final class RequestBodyText {
    static final int LIMIT = 64 * 1024;
    private static final Set<String> HUMAN_FIELDS = Set.of("username", "displayName", "name", "reason", "detail", "note", "label", "phone", "ghiChu", "q", "search");
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private RequestBodyText() {}

    record Read(HttpServletRequest request, Map<String, String> fields) {}

    static boolean wanted(HttpServletRequest req) {
        String m = req.getMethod(), type = req.getContentType();
        return (m.equals("POST") || m.equals("PUT") || m.equals("PATCH")) && type != null && type.toLowerCase(Locale.ROOT).contains("json")
                && req.getContentLengthLong() <= LIMIT;
    }

    static Read read(HttpServletRequest req) throws IOException {
        InputStream rest = req.getInputStream();
        byte[] head = rest.readNBytes(LIMIT + 1);
        Map<String, String> fields = new LinkedHashMap<>();
        if (head.length <= LIMIT && head.length > 0) {
            try { collect(MAPPER.readTree(head), null, fields, 0); }
            catch (RuntimeException e) { /* khong phai JSON hop le: de tang sau tra loi 400 */ }
        }
        return new Read(new Replay(req, new SequenceInputStream(new ByteArrayInputStream(head), rest)), fields);
    }

    private static void collect(JsonNode n, String key, Map<String, String> out, int depth) {
        if (depth > 6 || out.size() >= 100) return;
        if (n.isString()) {
            if (key != null && HUMAN_FIELDS.contains(key)) out.put(out.containsKey(key) ? key + "#" + out.size() : key, n.asString());
        } else if (n.isObject()) {
            for (var e : n.properties()) collect(e.getValue(), e.getKey(), out, depth + 1);
        } else if (n.isArray()) {
            for (JsonNode child : n) collect(child, key, out, depth + 1);
        }
    }

    private static final class Replay extends HttpServletRequestWrapper {
        private final ServletInputStream stream;

        Replay(HttpServletRequest req, InputStream in) {
            super(req);
            stream = new ServletInputStream() {
                private boolean done;
                @Override public int read() throws IOException { int b = in.read(); done |= b < 0; return b; }
                @Override public int read(byte[] b, int off, int len) throws IOException { int n = in.read(b, off, len); done |= n < 0; return n; }
                @Override public boolean isFinished() { return done; }
                @Override public boolean isReady() { return true; }
                @Override public void setReadListener(ReadListener listener) { throw new UnsupportedOperationException(); }
            };
        }

        @Override public ServletInputStream getInputStream() { return stream; }

        @Override public BufferedReader getReader() {
            String enc = getCharacterEncoding();
            return new BufferedReader(new InputStreamReader(stream, enc == null ? StandardCharsets.UTF_8 : java.nio.charset.Charset.forName(enc)));
        }
    }
}
