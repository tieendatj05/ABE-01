package com.medabe.storage.agent;

import com.medabe.storage.domain.AgentLog;
import com.medabe.storage.domain.AgentRepos;
import com.medabe.storage.domain.ConfigKv;
import com.medabe.storage.domain.Repos;
import com.medabe.storage.domain.SecurityEvent;
import com.medabe.storage.service.EventService;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * CUA KIEM SOAT cua moi agent: truoc khi hanh dong phai xin phep o day. Kiem theo thu tu: co QUYEN khong, agent co dang bat khong,
 * co dang DUNG KHAN CAP khong, con trong GIOI HAN so luot khong. Moi lan cho phep/tu choi deu ghi nhat ky agent.
 */
@Service
public class AgentGovernor {
    /** Phat ra khi bat/tat agent hoac dung khan cap (va luc khoi dong) de agent canh gac web doi che do. */
    public record AgentStateChanged(boolean webGuardActive) {}

    public static final String ALLOWED = "CHO_PHEP", DENIED = "TU_CHOI";
    private static final String K_STOP = "agents.stop", K_OFF = "agents.off.";

    private final AgentProps props;
    private final Repos.Kv kv;
    private final AgentRepos.Logs logs;
    private final ApplicationEventPublisher publisher;
    private final Clock clock;
    private final Map<String, Long> lastDenial = new ConcurrentHashMap<>();

    public AgentGovernor(AgentProps props, Repos.Kv kv, AgentRepos.Logs logs, ApplicationEventPublisher publisher, Clock clock) {
        this.props = props; this.kv = kv; this.logs = logs; this.publisher = publisher; this.clock = clock;
    }

    private boolean flag(String key) { return kv.findById(key).map(v -> "true".equals(v.v)).orElse(false); }

    public boolean stopped() { return flag(K_STOP); }
    public boolean enabled(AgentDef a) { return props.enabled() && !flag(K_OFF + a.name()); }

    /** 0 = khong gioi han o day. */
    public int limitPerHour(Capability c) {
        return switch (c) {
            case TAO_SU_CO -> props.incidentsPerHour();
            case DE_XUAT -> props.proposalsPerHour();
            case THUC_THI_DA_DUYET -> props.actionsPerHour();
            case KHOA_THIET_BI -> props.deviceLocksPerHour();
            case GOI_AI_BEN_NGOAI -> props.aiCallsPerHour();
            default -> 0;
        };
    }

    /** null = duoc phep; nguoc lai la ma ly do tu choi. Khong ghi nhat ky. */
    public String refusal(AgentDef a, Capability c) {
        if (!a.has(c)) return "KHONG_CO_QUYEN";
        if (!enabled(a)) return "AGENT_DANG_TAT";
        if (c.stoppable && stopped()) return "DANG_DUNG_KHAN_CAP";
        int max = limitPerHour(c);
        if (max > 0 && logs.countByAgentAndActionAndDecisionAndTsAfter(a.name(), c.name(), ALLOWED, Instant.now(clock).minus(Duration.ofHours(1))) >= max) return "VUOT_GIOI_HAN";
        return null;
    }

    /** Xin phep truoc khi hanh dong. Tra ve dong nhat ky (de bo sung ket qua) hoac null neu bi tu choi. */
    public synchronized AgentLog allow(AgentDef a, Capability c, String target, String actor, Long incidentId) {
        String why = refusal(a, c);
        if (why == null) return write(a, c.name(), target, ALLOWED, null, actor, incidentId);
        deny(a, c.name(), target, why, actor, incidentId);
        return null;
    }

    /** Ghi mot lan tu choi; cung (agent, viec, ly do) chi ghi toi da 1 dong/phut de khong ngap nhat ky. */
    public void deny(AgentDef a, String action, String target, String why, String actor, Long incidentId) {
        long now = clock.millis();
        Long last = lastDenial.put(a.name() + "|" + action + "|" + why, now);
        if (last == null || now - last > 60_000) write(a, action, target, DENIED, why, actor, incidentId);
        else lastDenial.put(a.name() + "|" + action + "|" + why, last);
    }

    public AgentLog write(AgentDef a, String action, String target, String decision, String detail, String actor, Long incidentId) {
        AgentLog l = new AgentLog();
        l.ts = Instant.now(clock); l.agent = a.name(); l.action = action; l.target = cut(target, 300);
        l.decision = decision; l.detail = cut(detail, 1000); l.actor = actor == null ? "tu-dong" : actor; l.incidentId = incidentId;
        return logs.save(l);
    }

    public AgentLog save(AgentLog l) { return logs.save(l); }

    static String cut(String s, int max) { return s == null || s.length() <= max ? s : s.substring(0, max); }

    public synchronized void setStopped(boolean stop, String actor, String reason) {
        kv.save(new ConfigKv(K_STOP, String.valueOf(stop)));
        write(AgentDef.DIEU_PHOI, stop ? "DUNG_KHAN_CAP" : "BO_DUNG_KHAN_CAP", "tat-ca", ALLOWED, reason, actor, null);
        announce();
    }

    public synchronized void setEnabled(AgentDef a, boolean on, String actor, String reason) {
        kv.save(new ConfigKv(K_OFF + a.name(), String.valueOf(!on)));
        write(a, on ? "BAT_AGENT" : "TAT_AGENT", a.name(), ALLOWED, reason, actor, null);
        announce();
    }

    @EventListener(ApplicationReadyEvent.class)
    public void announce() {
        publisher.publishEvent(new AgentStateChanged(!stopped() && enabled(AgentDef.CANH_GAC_WEB)));
    }

    /** Ghi viec khoa IP cua agent canh gac web vao nhat ky agent. */
    @EventListener
    public void onSecurity(EventService.SecurityEventRecorded ev) {
        SecurityEvent e = ev.event();
        if (!"WEB_IP_BLOCKED".equals(e.type)) return;
        write(AgentDef.CANH_GAC_WEB, Capability.KHOA_IP_TAM.name(), e.subject, ALLOWED, e.detail, null, null);
    }
}
