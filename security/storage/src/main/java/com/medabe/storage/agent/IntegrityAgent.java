package com.medabe.storage.agent;

import com.medabe.storage.domain.AgentIncident;
import com.medabe.storage.domain.KeyHeaderEntity;
import com.medabe.storage.domain.MedicalRecord;
import com.medabe.storage.domain.Repos;
import com.medabe.storage.domain.ResearchRepos;
import com.medabe.storage.domain.SecurityEvent;
import com.medabe.storage.service.EventService;
import com.medabe.storage.web.KeyHeaderHistory;
import com.medabe.storage.web.RecordKeyRestore;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * AGENT GIAM SAT TOAN VEN KHOA. May chu khong co DEK nen khong tu biet khoa boc dung hay rac; dau hieu duy nhat la ung dung cua nguoi doc
 * bao "giai ma that bai". Agent lan ra lan boc lai gan nhat (ai, luc nao) va de xuat khoi phuc.
 * Chong bao gia: khoi phuc chi dua khoa ve ban truoc (nguoi doc van mo duoc va se boc lai); de xuat HAN CHE tai khoan chi khi >= 2 nguoi khac nhau cung bao.
 */
@Service
public class IntegrityAgent {
    private static final Logger LOG = LoggerFactory.getLogger("medabe.agent");
    private static final Pattern RECORD = Pattern.compile("bản ghi ([0-9a-f]{8}-[0-9a-f-]{27})");
    private static final Pattern REPORTER = Pattern.compile("bao-loi=(\\S+)");

    private final CoordinatorAgent coordinator;
    private final ResponderAgent responder;
    private final AgentGovernor governor;
    private final Repos.Records records;
    private final Repos.KeyHeaders headers;
    private final KeyHeaderHistory history;
    private final ResearchRepos.Users users;
    private final ObjectMapper mapper;

    public IntegrityAgent(CoordinatorAgent coordinator, ResponderAgent responder, AgentGovernor governor, Repos.Records records, Repos.KeyHeaders headers,
                          KeyHeaderHistory history, ResearchRepos.Users users, ObjectMapper mapper) {
        this.coordinator = coordinator; this.responder = responder; this.governor = governor; this.records = records; this.headers = headers;
        this.history = history; this.users = users; this.mapper = mapper;
    }

    @EventListener
    public void onSecurity(EventService.SecurityEventRecorded ev) {
        try { handle(ev.event()); }
        catch (RuntimeException e) { LOG.warn("Agent giam sat toan ven loi: {}", e.toString()); }
    }

    private void handle(SecurityEvent e) {
        if (!"DECRYPT_FAIL".equals(e.type) || e.source == null || !e.source.startsWith("device:") || !governor.enabled(AgentDef.GIAM_SAT_TOAN_VEN)) return;
        Matcher m = RECORD.matcher(e.detail);
        if (!m.find()) return;
        MedicalRecord r = records.findById(m.group(1)).orElse(null);
        if (r == null) return;
        String reporter = e.deviceGid == null ? "?" : users.findByGid(e.deviceGid).map(u -> u.userId).orElse("thiet-bi:" + e.deviceGid);

        JsonNode envelope = mapper.readTree(r.envelope);
        boolean restored;       // khoa dang dung la ban quan tri vua khoi phuc: khong de xuat quay ve ban truoc (ban hong)
        if (envelope.path("v").asInt(0) == 3) {
            KeyHeaderEntity h = headers.findById(envelope.path("headerId").asString("")).orElse(null);
            List<JsonNode> hist = h == null ? List.of() : history.list(h);
            restored = h != null && history.currentIsRestored(h);
            if (!hist.isEmpty() && !restored) {
                suspected("header:" + h.id, h.id, ResponderAgent.Action.KHOI_PHUC_HEADER, hist.get(0).path("by").asString(""), hist.get(0).path("at").asString(""), reporter);
                return;
            }
        } else {
            restored = RecordKeyRestore.RESTORED.equals(r.rewrappedBy);
            if (r.prevEnvelope != null && !restored) {
                suspected("record:" + r.id, r.id, ResponderAgent.Action.KHOI_PHUC_BAN_GHI, r.rewrappedBy == null ? "" : r.rewrappedBy, String.valueOf(r.updatedAt), reporter);
                return;
            }
        }
        coordinator.report(AgentDef.GIAM_SAT_TOAN_VEN, CoordinatorAgent.Kind.GIAI_MA_THAT_BAI, "record:" + r.id, null, "WARN",
                "bao-loi=" + reporter + (restored
                        ? " | khoá đang dùng là bản quản trị vừa khôi phục: cho máy đọc đăng nhập lại; vẫn lỗi thì chọn bản khác ở tab Quyền ABE"
                        : " | khoá chưa từng được bọc lại: khoá lỗi thời trên máy đọc, hoặc dữ liệu bị sửa trong CSDL"));
    }

    private void suspected(String subject, String targetId, ResponderAgent.Action restore, String rewrapper, String at, String reporter) {
        AgentIncident i = coordinator.report(AgentDef.GIAM_SAT_TOAN_VEN, CoordinatorAgent.Kind.PHA_HOAI_KHOA, subject, rewrapper, "CRITICAL",
                "bao-loi=" + reporter + " | khoá được bọc lại lúc " + at + " bởi " + (rewrapper.isBlank() ? "không rõ" : rewrapper));
        if (i == null) return;
        responder.propose(AgentDef.GIAM_SAT_TOAN_VEN, i.id, restore, targetId, "Có người không giải mã được sau lần bọc lại khoá gần nhất");
        if (rewrapper.startsWith("u-") && reporters(i.evidence, rewrapper).size() >= 2)
            responder.propose(AgentDef.GIAM_SAT_TOAN_VEN, i.id, ResponderAgent.Action.HAN_CHE_TAI_KHOAN, rewrapper,
                    "Từ 2 người trở lên không giải mã được sau khi tài khoản này bọc lại khoá (cần xác minh: có thể do lỗi phần mềm)");
    }

    /** Cac nguoi bao loi KHAC NHAU, khong tinh chinh nguoi bi nghi. */
    static Set<String> reporters(String evidence, String suspect) {
        Set<String> out = new HashSet<>();
        Matcher m = REPORTER.matcher(evidence);
        while (m.find()) if (!m.group(1).equals(suspect)) out.add(m.group(1));
        return out;
    }
}
