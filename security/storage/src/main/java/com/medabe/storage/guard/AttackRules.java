package com.medabe.storage.guard;

import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import tools.jackson.databind.ObjectMapper;

/** Nap luat tu web-guard-rules.json (dung chung voi Node) va so khop mot yeu cau. Khong co trang thai. */
public final class AttackRules {
    static final int MAX_SCAN = 4096;

    public record Rule(String id, String name, boolean high, Set<String> where, List<Pattern> patterns) {}
    /** Phan cua yeu cau duoc kiem tra. */
    public record Input(String method, String path, String query, String userAgent, List<String> headerValues) {}

    private final List<Rule> rules;
    private final Set<String> badMethods;

    private AttackRules(List<Rule> rules, Set<String> badMethods) { this.rules = rules; this.badMethods = badMethods; }

    @SuppressWarnings("unchecked")
    public static AttackRules load() {
        try (InputStream in = AttackRules.class.getResourceAsStream("/web-guard-rules.json")) {
            if (in == null) throw new IllegalStateException("Thieu web-guard-rules.json");
            Map<String, Object> doc = new ObjectMapper().readValue(in, Map.class);
            List<Rule> rules = new ArrayList<>();
            for (Map<String, Object> r : (List<Map<String, Object>>) doc.get("luat")) {
                rules.add(new Rule((String) r.get("id"), (String) r.get("ten"), "CAO".equals(r.get("muc")),
                        Set.copyOf((List<String>) r.get("noi")),
                        ((List<String>) r.get("mau")).stream().map(p -> Pattern.compile(p, Pattern.CASE_INSENSITIVE)).toList()));
            }
            Set<String> methods = ((List<String>) doc.get("phuongThucCam")).stream().collect(Collectors.toUnmodifiableSet());
            return new AttackRules(List.copyOf(rules), methods);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Giai ma %xx toi da 2 lan (bat ma hoa kep); chuoi loi giu nguyen; cat ngan de gioi han chi phi regex. */
    static String decode(String s) {
        if (s == null) return "";
        String v = s.length() > MAX_SCAN ? s.substring(0, MAX_SCAN) : s;
        for (int i = 0; i < 2 && (v.indexOf('%') >= 0 || v.indexOf('+') >= 0); i++) {
            try { v = URLDecoder.decode(v, StandardCharsets.UTF_8); } catch (IllegalArgumentException e) { break; }
        }
        return v;
    }

    public Optional<Rule> match(Input in) {
        if (in.method() != null && badMethods.contains(in.method().toUpperCase(Locale.ROOT)))
            return Optional.of(new Rule("PHUONG_THUC_CAM", "Phương thức HTTP không dùng trong hệ thống", true, Set.of(), List.of()));
        String path = decode(in.path());
        String raw = (in.path() == null ? "" : in.path()) + (in.query() == null ? "" : "?" + in.query());
        String url = path + (in.query() == null ? "" : "?" + decode(in.query()));
        String ua = decode(in.userAgent());
        for (Rule r : rules) {
            for (Pattern p : r.patterns()) {
                if (r.where().contains("url") && (p.matcher(url).find() || p.matcher(cut(raw)).find())) return Optional.of(r);
                if (r.where().contains("duongdan") && p.matcher(path).find()) return Optional.of(r);
                if (r.where().contains("useragent") && p.matcher(ua).find()) return Optional.of(r);
                if (r.where().contains("header")) {
                    for (String h : in.headerValues()) if (p.matcher(cut(h)).find()) return Optional.of(r);
                }
            }
        }
        return Optional.empty();
    }

    /** So khop MOT chuoi trong than yeu cau voi cac luat ap dung cho tham so URL (bo luat "nghi ngo" vi van ban tu do de nham). */
    public Optional<Rule> matchText(String value) {
        if (value == null || value.length() < 3) return Optional.empty();
        String v = cut(value);
        for (Rule r : rules) {
            if (!r.where().contains("url") || "SQLI_NGHI_NGO".equals(r.id())) continue;
            for (Pattern p : r.patterns()) {
                if (!p.matcher(v).find()) continue;
                boolean exploit = "LOG4SHELL".equals(r.id()) || "SPRING4SHELL".equals(r.id());
                return Optional.of(new Rule(r.id(), r.name(), exploit, r.where(), r.patterns()));
            }
        }
        return Optional.empty();
    }

    private static String cut(String s) { return s.length() > MAX_SCAN ? s.substring(0, MAX_SCAN) : s; }
}
