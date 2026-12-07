package com.medabe.storage.guard;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Cau hinh agent chong tan cong web.
 * mode: block (phat hien + chan, mac dinh) | monitor (chi ghi + bao, khong chan) | off.
 * Cac nguong tinh theo MOT dia chi IP.
 */
@ConfigurationProperties(prefix = "medabe.guard")
public record GuardProps(
        String mode,
        String allow,                 // danh sach IP khong bao gio bi khoa, cach nhau dau phay
        boolean banLoopback,          // mac dinh false: may chu khong tu khoa chinh no (bat de thu nghiem tren mot may)
        int floodRequests, int floodWindowSeconds,
        int loginFailThreshold, int loginFailWindowSeconds,
        int deniedThreshold, int deniedWindowSeconds,
        int notFoundThreshold, int notFoundWindowSeconds,
        int banMinutes,               // lan khoa dau; lan 2 = x4, lan 3 tro di = 24 gio
        // ---- Canh bao khan cap ----
        boolean alertPopup,           // cua so/thong bao tren may chu (Windows)
        String telegramToken, String telegramChat, String telegramApi,
        String webhook,               // Slack/Discord/he thong rieng: POST {"text":..., "content":...}
        int alertCooldownMinutes, int alertMaxPerHour,
        String alertLog) {

    public boolean off() { return "off".equalsIgnoreCase(mode); }
    public boolean monitorOnly() { return "monitor".equalsIgnoreCase(mode); }
}
