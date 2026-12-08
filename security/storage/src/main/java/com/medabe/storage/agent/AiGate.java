package com.medabe.storage.agent;

import com.medabe.storage.MedProps;
import com.medabe.storage.domain.AgentLog;
import com.medabe.storage.domain.AgentRepos;
import com.medabe.storage.service.GeminiClient;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * DUONG DUY NHAT goi mo hinh AI: kiem ngan sach (luot/gio, luot/ngay, token/ngay), tam nghi sau 3 loi lien tiep,
 * va LUU cau lenh, dau ra, so token, thoi gian cua tung lan goi.
 */
@Component
public class AiGate {
    /** result == null: khong goi, ly do o `refusal`. */
    public record Reply(GeminiClient.Result result, String refusal) {}

    private static final int MAX_ERRORS = 3;
    private static final Duration PAUSE = Duration.ofMinutes(15);

    private final MedProps med;
    private final AgentProps props;
    private final GeminiClient client;
    private final AgentGovernor governor;
    private final AgentRepos.Logs logs;
    private final Clock clock;
    private int errors;
    private Instant pausedUntil = Instant.EPOCH;

    public AiGate(MedProps med, AgentProps props, GeminiClient client, AgentGovernor governor, AgentRepos.Logs logs, Clock clock) {
        this.med = med; this.props = props; this.client = client; this.governor = governor; this.logs = logs; this.clock = clock;
    }

    public boolean configured() { return med.aiEnabled() && med.geminiApiKey() != null && !med.geminiApiKey().isBlank(); }
    public String model() { return med.aiModel(); }

    private Instant dayAgo() { return Instant.now(clock).minus(Duration.ofDays(1)); }

    private String budgetRefusal() {
        if (Instant.now(clock).isBefore(pausedUntil)) return "TAM_NGHI_SAU_LOI";
        if (logs.countByActionAndDecisionAndTsAfter(Capability.GOI_AI_BEN_NGOAI.name(), AgentGovernor.ALLOWED, dayAgo()) >= props.aiCallsPerDay()) return "VUOT_LUOT_NGAY";
        if (logs.tokensInSince(dayAgo()) + logs.tokensOutSince(dayAgo()) >= props.aiTokensPerDay()) return "VUOT_TOKEN_NGAY";
        return null;
    }

    public synchronized Reply call(String prompt, String target, String actor, Long incidentId) {
        if (!configured()) return new Reply(null, "CHUA_CAU_HINH_AI");
        String why = budgetRefusal();
        if (why != null) { governor.deny(AgentDef.PHAN_TICH, Capability.GOI_AI_BEN_NGOAI.name(), target, why, actor, incidentId); return new Reply(null, why); }
        why = governor.refusal(AgentDef.PHAN_TICH, Capability.GOI_AI_BEN_NGOAI);
        AgentLog row = governor.allow(AgentDef.PHAN_TICH, Capability.GOI_AI_BEN_NGOAI, target, actor, incidentId);
        if (row == null) return new Reply(null, why == null ? "VUOT_GIOI_HAN" : why);

        long t0 = System.nanoTime();
        GeminiClient.Result r;
        try { r = client.generate(med.aiModel(), med.geminiApiKey(), prompt, med.aiTimeoutMs()); }
        catch (RuntimeException e) { r = new GeminiClient.Result(0, null, e.getClass().getSimpleName()); }
        row.latencyMs = (System.nanoTime() - t0) / 1_000_000;
        row.model = med.aiModel();
        row.promptText = AgentGovernor.cut(prompt, 20_000);
        row.outputText = AgentGovernor.cut(r.text() != null ? r.text() : new Redactor().apply(r.error()), 20_000);
        row.tokensIn = r.tokensIn();
        row.tokensOut = r.tokensOut();
        if (r.text() != null && r.tokensIn() == 0 && r.tokensOut() == 0) {      // nha cung cap khong bao so token: UOC LUONG ~4 ky tu/token va danh dau
            row.tokensIn = prompt.length() / 4; row.tokensOut = r.text().length() / 4; row.detail = "token-uoc-luong";
        }
        if (r.text() == null) {
            row.detail = "LOI_GOI_AI HTTP " + r.httpStatus();
            if (++errors >= MAX_ERRORS) { pausedUntil = Instant.now(clock).plus(PAUSE); errors = 0; }
        } else errors = 0;
        governor.save(row);
        return new Reply(r, null);
    }

    /** Chi dung trong kiem thu. */
    public synchronized void resetState() { errors = 0; pausedUntil = Instant.EPOCH; }

    public Map<String, Object> usage() {
        Instant hour = Instant.now(clock).minus(Duration.ofHours(1));
        long totalIn = logs.tokensInSince(Instant.EPOCH), totalOut = logs.tokensOutSince(Instant.EPOCH);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("configured", configured());
        m.put("model", configured() ? med.aiModel() : null);
        m.put("callsLastHour", logs.countByActionAndDecisionAndTsAfter(Capability.GOI_AI_BEN_NGOAI.name(), AgentGovernor.ALLOWED, hour));
        m.put("callsLastDay", logs.countByActionAndDecisionAndTsAfter(Capability.GOI_AI_BEN_NGOAI.name(), AgentGovernor.ALLOWED, dayAgo()));
        m.put("callsTotal", logs.countByActionAndDecisionAndTsAfter(Capability.GOI_AI_BEN_NGOAI.name(), AgentGovernor.ALLOWED, Instant.EPOCH));
        m.put("tokensInTotal", totalIn);
        m.put("tokensOutTotal", totalOut);
        m.put("cost", totalIn / 1e6 * props.aiPriceInPerMillion() + totalOut / 1e6 * props.aiPriceOutPerMillion());
        m.put("currency", props.aiPriceCurrency());
        m.put("priceConfigured", props.aiPriceInPerMillion() > 0 || props.aiPriceOutPerMillion() > 0);
        return m;
    }
}
