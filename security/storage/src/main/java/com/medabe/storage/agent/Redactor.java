package com.medabe.storage.agent;

import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * CHE du lieu truoc khi gui ra ngoai: bi mat, email, tai khoan, ma, IP, so dai (CCCD/dien thoai), ly do nhap tay.
 * Cung mot gia tri trong mot lan phan tich nhan cung mot bi danh (IP_1, NGUOI_1...) de van suy luan duoc.
 */
public final class Redactor {
    private static final Pattern SECRET = Pattern.compile("(?i)(bearer\\s+\\S+|[0-9a-f]{24,})");
    private static final Pattern REASON = Pattern.compile("(?i)ly-do=(\"[^\"]*\"?|\\S.*$)");
    private static final Pattern EMAIL = Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}");
    private static final Pattern USER = Pattern.compile("u-[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}");
    private static final Pattern UUID = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");
    private static final Pattern IPV4 = Pattern.compile("\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b");
    private static final Pattern IPV6 = Pattern.compile("(?:[0-9a-fA-F]{1,4}:){4,7}[0-9a-fA-F]{1,4}|(?:[0-9a-fA-F]{1,4}:)+:(?:[0-9a-fA-F]{1,4}(?::[0-9a-fA-F]{1,4})*)?");
    private static final Pattern LONG_NUMBER = Pattern.compile("\\d{9,}");

    private final Map<String, String> aliases = new HashMap<>();
    private final Map<String, Integer> counters = new HashMap<>();

    public String apply(String text) {
        if (text == null) return "";
        String s = REASON.matcher(text).replaceAll("ly-do=<an>");
        s = EMAIL.matcher(s).replaceAll("<email>");
        s = alias(USER, s, "NGUOI");
        s = alias(UUID, s, "MA");
        s = SECRET.matcher(s).replaceAll("<redacted>");
        s = alias(IPV4, s, "IP");
        s = alias(IPV6, s, "IP");
        return LONG_NUMBER.matcher(s).replaceAll("<so>");
    }

    private String alias(Pattern p, String s, String kind) {
        Matcher m = p.matcher(s);
        StringBuilder out = new StringBuilder();
        while (m.find()) m.appendReplacement(out, aliases.computeIfAbsent(m.group(), k -> kind + "_" + counters.merge(kind, 1, Integer::sum)));
        m.appendTail(out);
        return out.toString();
    }
}
