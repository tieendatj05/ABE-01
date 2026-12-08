package com.medabe.storage.agent;

import com.medabe.storage.domain.AgentLog;
import com.medabe.storage.domain.AgentProposal;
import com.medabe.storage.domain.AgentRepos;
import com.medabe.storage.domain.ConfigKv;
import com.medabe.storage.domain.KeyHeaderEntity;
import com.medabe.storage.domain.Repos;
import com.medabe.storage.guard.WebGuardService;
import com.medabe.storage.research.IdentityService;
import com.medabe.storage.service.AuditService;
import com.medabe.storage.service.EventService;
import com.medabe.storage.web.KeyHeaderHistory;
import com.medabe.storage.web.RecordKeyRestore;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * AGENT UNG PHO + so DE XUAT. Cac agent khac chi duoc NEU de xuat; hanh dong chi chay khi mot Quan tri duyet, kem ly do, va chi gom 5 viec duoi day.
 * Lenh khoi phuc ghi nho trang thai luc de xuat: doi tuong da doi sau do thi tu choi (khong khoi phuc nham ban).
 */
@Service
public class ResponderAgent {
    public static final String PENDING = "CHO_DUYET", DONE = "DA_THUC_HIEN", REJECTED = "TU_CHOI", EXPIRED = "HET_HAN", FAILED = "LOI";

    public enum Action {
        CHAN_IP_7_NGAY("Khoá địa chỉ IP trong 7 ngày"),
        HAN_CHE_TAI_KHOAN("Hạn chế tài khoản (chỉ còn đọc được dữ liệu tự nhập)"),
        KHOI_PHUC_HEADER("Khôi phục khoá của header dùng chung về bản trước"),
        KHOI_PHUC_BAN_GHI("Khôi phục khoá của bản ghi về bản trước"),
        TAT_TRUY_CAP_TU_XA("Tắt truy cập từ xa qua Internet");

        public final String label;
        Action(String label) { this.label = label; }
    }

    private final AgentProps props;
    private final AgentGovernor governor;
    private final AgentRepos.Proposals proposals;
    private final AgentRepos.Incidents incidents;
    private final WebGuardService guard;
    private final ObjectProvider<IdentityService> identity;
    private final Repos.KeyHeaders headers;
    private final KeyHeaderHistory history;
    private final Repos.Records records;
    private final RecordKeyRestore recordRestore;
    private final Repos.Kv kv;
    private final AuditService audit;
    private final EventService events;
    private final Clock clock;

    public ResponderAgent(AgentProps props, AgentGovernor governor, AgentRepos.Proposals proposals, AgentRepos.Incidents incidents, WebGuardService guard,
                          ObjectProvider<IdentityService> identity, Repos.KeyHeaders headers, KeyHeaderHistory history, Repos.Records records,
                          RecordKeyRestore recordRestore, Repos.Kv kv, AuditService audit, EventService events, Clock clock) {
        this.props = props; this.governor = governor; this.proposals = proposals; this.incidents = incidents; this.guard = guard;
        this.identity = identity; this.headers = headers; this.history = history; this.records = records;
        this.recordRestore = recordRestore; this.kv = kv; this.audit = audit; this.events = events; this.clock = clock;
    }

    private static ResponseStatusException err(HttpStatus s, String code) { return new ResponseStatusException(s, code); }

    /** Neu de xuat. Tra ve de xuat dang cho (moi hoac da co), null neu agent khong duoc phep hoac khong co gi de lam. */
    public synchronized AgentProposal propose(AgentDef by, Long incidentId, Action action, String target, String reason) {
        if (target == null || target.isBlank() || !governor.enabled(by)) return null;
        expireOld();
        Instant now = Instant.now(clock);
        boolean restore = action == Action.KHOI_PHUC_HEADER || action == Action.KHOI_PHUC_BAN_GHI;
        for (AgentProposal p : proposals.findByActionCodeAndTargetAndCreatedAtAfter(action.name(), target, now.minus(Duration.ofHours(props.proposalHours())))) {
            // Con dang cho, hoac vua duoc quyet dinh trong 1 gio: khong hoi lai. Rieng khoi phuc DA thuc hien: loi sau do la tu mot lan boc lai MOI.
            if (PENDING.equals(p.status) || (p.createdAt.isAfter(now.minus(Duration.ofHours(1))) && !(restore && DONE.equals(p.status)))) return p;
        }
        String param = currentState(action, target);
        if (param == null) return null;
        if (governor.allow(by, Capability.DE_XUAT, action.name() + " " + target, null, incidentId) == null) return null;
        AgentProposal p = new AgentProposal();
        p.incidentId = incidentId; p.createdAt = now; p.expiresAt = now.plus(Duration.ofHours(props.proposalHours()));
        p.proposedBy = by.name(); p.actionCode = action.name(); p.target = target; p.param = param;
        p.reason = AgentGovernor.cut(reason, 1000); p.status = PENDING;
        p = proposals.save(p);
        events.record("agent", "PROPOSAL_PENDING", "CRITICAL", "Đề xuất #" + p.id + " chờ duyệt: " + action.label, "DX-" + p.id, null);
        return p;
    }

    /** Trang thai hien tai cua doi tuong (de phat hien da doi); null = khong co gi de khoi phuc. */
    private String currentState(Action action, String target) {
        return switch (action) {
            case KHOI_PHUC_HEADER -> headers.findById(target).filter(h -> !history.list(h).isEmpty() && !history.currentIsRestored(h)).map(h -> String.valueOf(h.updatedAt)).orElse(null);
            case KHOI_PHUC_BAN_GHI -> records.findById(target).filter(r -> r.prevEnvelope != null && !RecordKeyRestore.RESTORED.equals(r.rewrappedBy)).map(r -> String.valueOf(r.updatedAt)).orElse(null);
            default -> "";
        };
    }

    @Scheduled(fixedDelay = 600_000, initialDelay = 60_000)
    public void expireOld() {
        Instant now = Instant.now(clock);
        for (AgentProposal p : proposals.findByStatus(PENDING)) {
            if (p.expiresAt.isAfter(now)) continue;
            p.status = EXPIRED; p.decidedAt = now;
            proposals.save(p);
        }
    }

    private AgentProposal pending(long id) {
        AgentProposal p = proposals.findById(id).orElseThrow(() -> err(HttpStatus.NOT_FOUND, "KHONG_CO_DE_XUAT"));
        if (!PENDING.equals(p.status)) throw err(HttpStatus.CONFLICT, "DE_XUAT_DA_XU_LY");
        if (!p.expiresAt.isAfter(Instant.now(clock))) { p.status = EXPIRED; proposals.save(p); throw err(HttpStatus.CONFLICT, "DE_XUAT_HET_HAN"); }
        return p;
    }

    private static String noteOf(String note) {
        String n = note == null ? "" : note.strip();
        if (n.length() < 8) throw err(HttpStatus.BAD_REQUEST, "REASON_REQUIRED");
        return n.length() > 300 ? n.substring(0, 300) : n;
    }

    /** Quan tri DUYET: kiem lai quyen cua agent ung pho (tat/dung khan/gioi han), thuc thi, ghi ket qua. */
    public synchronized AgentProposal approve(long id, String adminId, String note) {
        AgentProposal p = pending(id);
        String why = noteOf(note);
        Action action = Action.valueOf(p.actionCode);
        if (action == Action.HAN_CHE_TAI_KHOAN && p.target.equals(adminId)) throw err(HttpStatus.CONFLICT, "CANNOT_RESTRICT_SELF");
        String refused = governor.refusal(AgentDef.UNG_PHO, Capability.THUC_THI_DA_DUYET);
        AgentLog row = governor.allow(AgentDef.UNG_PHO, Capability.THUC_THI_DA_DUYET, p.actionCode + " " + p.target, adminId, p.incidentId);
        if (row == null) {
            String code = refused == null ? "VUOT_GIOI_HAN" : refused;
            throw err("VUOT_GIOI_HAN".equals(code) ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.CONFLICT, code);
        }
        try {
            p.outcome = execute(action, p, adminId, why);
            p.status = DONE;
        } catch (ResponseStatusException e) {
            p.outcome = "Không thực hiện được: " + e.getReason();
            p.status = FAILED;
        }
        p.decidedBy = adminId; p.decidedAt = Instant.now(clock); p.note = why;
        proposals.save(p);
        row.detail = p.outcome;
        governor.save(row);
        audit.log(adminId, "v2.agent.approve", "de-xuat=#" + p.id + " hanh-dong=" + p.actionCode + " ket-qua=" + p.status + " ly-do=\"" + why + "\"");
        if (DONE.equals(p.status) && p.incidentId != null) {
            incidents.findById(p.incidentId).ifPresent(i -> { i.status = "DONG"; i.updatedAt = Instant.now(clock); incidents.save(i); });
        }
        return p;
    }

    public synchronized AgentProposal reject(long id, String adminId, String note) {
        AgentProposal p = pending(id);
        String why = noteOf(note);
        p.status = REJECTED; p.decidedBy = adminId; p.decidedAt = Instant.now(clock); p.note = why;
        proposals.save(p);
        governor.write(AgentDef.UNG_PHO, "BI_TU_CHOI_DUYET", p.actionCode + " " + p.target, AgentGovernor.DENIED, why, adminId, p.incidentId);
        audit.log(adminId, "v2.agent.reject", "de-xuat=#" + p.id + " hanh-dong=" + p.actionCode + " ly-do=\"" + why + "\"");
        return p;
    }

    private String execute(Action action, AgentProposal p, String adminId, String why) {
        return switch (action) {
            case CHAN_IP_7_NGAY -> {
                if (!p.target.matches("[0-9a-fA-F:.]{3,45}") || !guard.banFor(p.target, "QUAN_TRI_DUYET", Duration.ofDays(7), adminId))
                    throw err(HttpStatus.CONFLICT, "KHONG_KHOA_DUOC_DIA_CHI_NAY");
                yield "Đã khoá " + p.target + " trong 7 ngày";
            }
            case HAN_CHE_TAI_KHOAN -> {
                IdentityService ids = identity.getIfAvailable();
                if (ids == null) throw err(HttpStatus.CONFLICT, "CHUA_BAT_CHE_DO_TAI_KHOAN");
                ids.restrict(p.target, adminId, "Theo đề xuất agent #" + p.id + ": " + why, true, true);
                yield "Đã hạn chế tài khoản, thu hồi phiên và đổi phiên bản khoá";
            }
            case KHOI_PHUC_HEADER -> {
                KeyHeaderEntity h = headers.findById(p.target).orElseThrow(() -> err(HttpStatus.NOT_FOUND, "KHONG_CO_HEADER"));
                if (!String.valueOf(h.updatedAt).equals(p.param)) throw err(HttpStatus.CONFLICT, "HEADER_DA_DOI_SAU_KHI_DE_XUAT");
                history.restore(h, 0, adminId);
                headers.save(h);
                audit.log(adminId, "v2.header.restore", "id=" + shortId(p.target) + " phien-ban=0 theo-de-xuat=#" + p.id);
                yield "Đã khôi phục khoá của header về bản trước";
            }
            case KHOI_PHUC_BAN_GHI -> {
                String state = currentState(action, p.target);
                if (state == null || !state.equals(p.param)) throw err(HttpStatus.CONFLICT, "BAN_GHI_DA_DOI_SAU_KHI_DE_XUAT");
                recordRestore.restore(p.target, 0);
                audit.log(adminId, "v2.record.restore", "id=" + shortId(p.target) + " phien-ban=truoc theo-de-xuat=#" + p.id);
                yield "Đã khôi phục khoá của bản ghi về bản trước";
            }
            case TAT_TRUY_CAP_TU_XA -> {
                kv.save(new ConfigKv("research.remote.enabled", "false"));
                kv.save(new ConfigKv("research.remote.url", ""));
                audit.log(adminId, "v2.remote.set", "TAT truy cap tu xa (Internet) theo-de-xuat=#" + p.id);
                yield "Đã tắt truy cập từ xa";
            }
        };
    }

    private static String shortId(String id) { return id.substring(0, Math.min(8, id.length())); }
}
