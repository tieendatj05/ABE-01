package com.medabe.storage.agent;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Gioi han cua he agent (medabe.agents.*). Moi so tinh cho TOAN HE THONG, khong theo nguoi dung. */
@ConfigurationProperties(prefix = "medabe.agents")
public record AgentProps(
        boolean enabled,                     // cong tac tong
        int incidentsPerHour,                // su co moi toi da / gio / agent
        int proposalsPerHour,                // de xuat toi da / gio / agent
        int actionsPerHour,                  // hanh dong da duyet duoc thuc thi toi da / gio
        int deviceLocksPerHour,              // agent thiet bi tu khoa toi da / gio
        int proposalHours,                   // de xuat het han sau bao nhieu gio
        boolean aiAuto,                      // tu goi AI khi co su co moi (chi khi AI da duoc cau hinh)
        int aiCallsPerHour, int aiCallsPerDay, int aiTokensPerDay,
        double aiPriceInPerMillion, double aiPriceOutPerMillion, String aiPriceCurrency) {}
