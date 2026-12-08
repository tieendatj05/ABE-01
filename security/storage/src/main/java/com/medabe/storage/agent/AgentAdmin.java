package com.medabe.storage.agent;

import com.medabe.storage.domain.AgentIncident;
import com.medabe.storage.domain.AgentLog;
import com.medabe.storage.domain.AgentProposal;
import com.medabe.storage.domain.AgentRepos;
import com.medabe.storage.service.AuditService;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/** Thao tac quan tri he agent, dung chung cho duong vao token va duong vao theo phien tai khoan. Nguoi goi PHAI da kiem quyen. */
@Component
public class AgentAdmin {
    public record ToggleIn(Boolean enabled, String reason) {}
    public record StopIn(Boolean stopped, String reason) {}
    public record NoteIn(String note) {}

    private final AgentGovernor governor;
    private final AgentRepos.Logs logs;
    private final AgentRepos.Incidents incidents;
    private final AgentRepos.Proposals proposals;
    private final ResponderAgent responder;
    private final AnalystAgent analyst;
    private final AiGate gate;
    private final AgentReport report;
    private final AuditService audit;
    private final Clock clock;

    public AgentAdmin(AgentGovernor governor, AgentRepos.Logs logs, AgentRepos.Incidents incidents, AgentRepos.Proposals proposals,
                      ResponderAgent responder, AnalystAgent analyst, AiGate gate, AgentReport report, AuditService audit, Clock clock) {
        this.governor = governor; this.logs = logs; this.incidents = incidents; this.proposals = proposals;
        this.responder = responder; this.analyst = analyst; this.gate = gate; this.report = report; this.audit = audit; this.clock = clock;
    }

    private static ResponseStatusException bad(String code) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, code); }

    private static String reasonOf(String reason) {
        String r = reason == null ? "" : reason.strip();
        if (r.length() < 8) throw bad("REASON_REQUIRED");
        return r.length() > 300 ? r.substring(0, 300) : r;
    }

    public Map<String, Object> status() {
        responder.expireOld();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("stopped", governor.stopped());
        m.put("agents", report.agents());
        m.put("actions", java.util.Arrays.stream(ResponderAgent.Action.values()).collect(java.util.stream.Collectors.toMap(Enum::name, a -> a.label)));
        m.put("proposals", proposals.findTop100ByOrderByIdDesc().stream().map(AgentAdmin::view).toList());
        m.put("incidents", incidents.findTop100ByOrderByUpdatedAtDesc().stream().map(AgentAdmin::view).toList());
        m.put("log", logs.findTop150ByOrderByIdDesc().stream().map(l -> view(l, false)).toList());
        m.put("ai", gate.usage());
        return m;
    }

    private static Map<String, Object> view(AgentProposal p) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", p.id); m.put("incidentId", p.incidentId); m.put("createdAt", String.valueOf(p.createdAt)); m.put("expiresAt", String.valueOf(p.expiresAt));
        m.put("proposedBy", p.proposedBy); m.put("action", p.actionCode); m.put("target", p.target); m.put("reason", p.reason);
        m.put("status", p.status); m.put("decidedBy", p.decidedBy); m.put("note", p.note); m.put("outcome", p.outcome);
        return m;
    }

    private static Map<String, Object> view(AgentIncident i) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", i.id); m.put("createdAt", String.valueOf(i.createdAt)); m.put("updatedAt", String.valueOf(i.updatedAt));
        m.put("kind", i.kind); m.put("title", i.title); m.put("subject", i.subject); m.put("suspect", i.suspect);
        m.put("severity", i.severity); m.put("status", i.status); m.put("hits", i.hits); m.put("evidence", i.evidence);
        m.put("analysis", i.analysis); m.put("analysisBy", i.analysisBy);
        return m;
    }

    private static Map<String, Object> view(AgentLog l, boolean full) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", l.id); m.put("ts", String.valueOf(l.ts)); m.put("agent", l.agent); m.put("action", l.action); m.put("target", l.target);
        m.put("decision", l.decision); m.put("detail", l.detail); m.put("actor", l.actor); m.put("incidentId", l.incidentId);
        m.put("model", l.model); m.put("tokensIn", l.tokensIn); m.put("tokensOut", l.tokensOut); m.put("latencyMs", l.latencyMs);
        if (full) { m.put("prompt", l.promptText); m.put("output", l.outputText); }
        return m;
    }

    /** Mot dong nhat ky day du, gom cau lenh da gui va cau tra loi cua mo hinh. */
    public Map<String, Object> logEntry(long id) {
        return view(logs.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "KHONG_CO_DONG_NHAT_KY")), true);
    }

    public Map<String, Object> toggle(String agent, ToggleIn in, String actor) {
        AgentDef def = java.util.Arrays.stream(AgentDef.values()).filter(a -> a.name().equals(agent)).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "KHONG_CO_AGENT"));
        if (in == null || in.enabled() == null) throw bad("ENABLED_REQUIRED");
        String why = reasonOf(in.reason());
        governor.setEnabled(def, in.enabled(), actor, why);
        audit.log(actor, "v2.agent.toggle", def.name() + "=" + (in.enabled() ? "BAT" : "TAT") + " ly-do=\"" + why + "\"");
        return status();
    }

    public Map<String, Object> stop(StopIn in, String actor) {
        if (in == null || in.stopped() == null) throw bad("STOPPED_REQUIRED");
        // Bam DUNG thi khong bat go ly do (khan cap); cho CHAY LAI thi phai co ly do.
        String why = in.stopped() ? (in.reason() == null || in.reason().isBlank() ? "dừng khẩn cấp" : in.reason().strip()) : reasonOf(in.reason());
        governor.setStopped(in.stopped(), actor, why);
        audit.log(actor, "v2.agent.stop", (in.stopped() ? "DUNG KHAN CAP" : "CHO CHAY LAI") + " ly-do=\"" + why + "\"");
        return status();
    }

    public Map<String, Object> approve(long id, NoteIn in, String actor) { return view(responder.approve(id, actor, in == null ? null : in.note())); }

    public Map<String, Object> reject(long id, NoteIn in, String actor) { return view(responder.reject(id, actor, in == null ? null : in.note())); }

    public Map<String, Object> analyze(long id, String actor) { return view(analyst.analyze(id, actor)); }

    public Map<String, Object> close(long id, NoteIn in, String actor) {
        AgentIncident i = incidents.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "KHONG_CO_SU_CO"));
        String why = reasonOf(in == null ? null : in.note());
        i.status = "DONG"; i.updatedAt = Instant.now(clock);
        incidents.save(i);
        audit.log(actor, "v2.agent.incident.close", "su-co=#" + id + " ly-do=\"" + why + "\"");
        return view(i);
    }

    public Map<String, Object> report() { return Map.of("markdown", report.markdown()); }
}
