package com.medabe.storage.agent;

import com.medabe.storage.MedProps;
import com.medabe.storage.domain.AgentRepos;
import com.medabe.storage.guard.GuardProps;
import java.time.Clock;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Bang khai bao agent (tac vu, quyen, ai phe duyet, pham vi, gioi han, dieu kien dung) sinh TU CHINH cau hinh va bang AgentDef ma may chu
 * dang cuong che, kem so lieu DO DUOC tu nhat ky agent.
 */
@Component
public class AgentReport {
    static final List<String> FORBIDDEN = List.of(
            "Đọc hoặc giải mã bệnh án (máy chủ không có khoá giải mã)",
            "Đổi chính sách ABE hoặc cấp khoá",
            "Xoá bệnh án, nhật ký hay dữ liệu khác",
            "Tạo tài khoản, đổi vai trò, duyệt tài khoản",
            "Chạy lệnh hệ điều hành hoặc câu lệnh SQL tự do");

    private final AgentProps props;
    private final GuardProps guard;
    private final MedProps med;
    private final AgentGovernor governor;
    private final AiGate gate;
    private final AgentRepos.Logs logs;
    private final Clock clock;
    @Value("${medabe.guard.max-bans-per-10min:50}")
    private int maxBansPer10Min = 50;

    public AgentReport(AgentProps props, GuardProps guard, MedProps med, AgentGovernor governor, AiGate gate, AgentRepos.Logs logs, Clock clock) {
        this.props = props; this.guard = guard; this.med = med; this.governor = governor; this.gate = gate; this.logs = logs; this.clock = clock;
    }

    String limits(AgentDef a) {
        return switch (a) {
            case DIEU_PHOI -> "Tối đa " + props.incidentsPerHour() + " sự cố mới và " + props.proposalsPerHour() + " đề xuất mỗi giờ";
            case CANH_GAC_WEB -> "Khoá lần đầu " + guard.banMinutes() + " phút, lần hai gấp 4, từ lần ba 24 giờ; tối đa " + maxBansPer10Min + " địa chỉ khoá mới trong 10 phút. "
                    + "Ngưỡng theo địa chỉ: " + guard.floodRequests() + " yêu cầu/" + guard.floodWindowSeconds() + " giây, " + guard.loginFailThreshold() + " lần đăng nhập sai/" + guard.loginFailWindowSeconds() + " giây";
            case BAO_VE_THIET_BI -> "Tối đa " + props.deviceLocksPerHour() + " lượt khoá mỗi giờ. Ngưỡng: " + med.failThreshold() + " lần giải mã hỏng/" + med.failWindowMinutes() + " phút, "
                    + med.agentDeniedThreshold() + " lần bị từ chối/" + med.agentDeniedWindowMinutes() + " phút";
            case GIAM_SAT_TOAN_VEN -> "Tối đa " + props.incidentsPerHour() + " sự cố và " + props.proposalsPerHour() + " đề xuất mỗi giờ; đề xuất hạn chế tài khoản chỉ khi từ 2 người khác nhau cùng báo lỗi";
            case PHAN_TICH -> props.aiCallsPerHour() + " lượt gọi/giờ, " + props.aiCallsPerDay() + " lượt/ngày, " + props.aiTokensPerDay() + " token/ngày, chờ tối đa " + med.aiTimeoutMs() / 1000 + " giây mỗi lượt";
            case UNG_PHO -> "Tối đa " + props.actionsPerHour() + " hành động mỗi giờ; đề xuất hết hạn sau " + props.proposalHours() + " giờ";
        };
    }

    public List<Map<String, Object>> agents() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (AgentDef a : AgentDef.values()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", a.name()); m.put("name", a.label);
            m.put("kind", a.usesLlm ? (gate.configured() ? "Mô hình ngôn ngữ " + gate.model() : "Luật có sẵn (mô hình AI chưa bật)") : "Chương trình theo luật, không dùng AI");
            m.put("task", a.task);
            m.put("permissions", a.capabilities().stream().map(c -> c.label).toList());
            m.put("approver", a.approver); m.put("scope", a.scope); m.put("limits", limits(a)); m.put("stop", a.stopConditions);
            m.put("enabled", governor.enabled(a));
            m.put("allowed", logs.countByAgentAndDecision(a.name(), AgentGovernor.ALLOWED));
            m.put("denied", logs.countByAgentAndDecision(a.name(), AgentGovernor.DENIED));
            out.add(m);
        }
        return out;
    }

    private static String cell(Object s) { return String.valueOf(s).replace("|", "/").replaceAll("[\\r\\n]+", " "); }

    @SuppressWarnings("unchecked")
    public String markdown() {
        List<Map<String, Object>> list = agents();
        Map<String, Object> ai = gate.usage();
        StringBuilder b = new StringBuilder();
        b.append("# Khai báo AI Agent trong hệ thống MedABE\n\n");
        b.append("Sinh tự động từ máy chủ lúc ").append(DateTimeFormatter.ofPattern("HH:mm dd/MM/yyyy").withZone(ZoneId.of("Asia/Ho_Chi_Minh")).format(clock.instant()))
                .append(" (giờ Việt Nam). Số liệu ở mục 4 là số đo được trong CSDL của máy chủ này.\n\n");
        b.append("Hệ thống có ").append(list.size()).append(" agent. Chỉ agent phân tích có thể dùng mô hình ngôn ngữ (")
                .append(gate.configured() ? "đang bật, mô hình " + gate.model() : "hiện CHƯA bật")
                .append("); các agent còn lại là chương trình chạy theo luật. Mọi thao tác của agent đi qua một cửa kiểm soát quyền và giới hạn trong mã nguồn.\n\n");
        b.append("## 1. Tác vụ, quyền, phê duyệt, phạm vi, giới hạn và điều kiện dừng\n\n");
        b.append("| Agent | Tác vụ | Quyền được thực hiện | Ai phê duyệt | Phạm vi | Giới hạn số lượt | Điều kiện dừng |\n|---|---|---|---|---|---|---|\n");
        for (Map<String, Object> a : list) {
            b.append("| ").append(cell(a.get("name"))).append(" | ").append(cell(a.get("task"))).append(" | ")
                    .append(cell(String.join("; ", (List<String>) a.get("permissions")))).append(" | ").append(cell(a.get("approver"))).append(" | ")
                    .append(cell(a.get("scope"))).append(" | ").append(cell(a.get("limits"))).append(" | ").append(cell(a.get("stop"))).append(" |\n");
        }
        b.append("\n## 2. Hành động bắt buộc phải được Quản trị duyệt\n\n");
        for (ResponderAgent.Action x : ResponderAgent.Action.values()) b.append("- ").append(x.label).append('\n');
        b.append("\nDừng khẩn cấp (một nút) chặn mọi hành động tự động, mọi hành động đã duyệt và mọi lượt gọi AI; việc theo dõi và cảnh báo vẫn chạy.\n");
        b.append("\n## 3. Việc không agent nào được làm\n\n");
        FORBIDDEN.forEach(f -> b.append("- ").append(f).append('\n'));
        b.append("\n## 4. Số liệu đo được\n\n| Agent | Lượt được phép | Lượt bị từ chối | Đang bật |\n|---|---|---|---|\n");
        for (Map<String, Object> a : list)
            b.append("| ").append(cell(a.get("name"))).append(" | ").append(a.get("allowed")).append(" | ").append(a.get("denied")).append(" | ")
                    .append(Boolean.TRUE.equals(a.get("enabled")) ? "có" : "không").append(" |\n");
        long estimated = logs.countByDetail("token-uoc-luong");
        b.append("\nMô hình AI lúc hệ thống chạy: ").append(ai.get("callsTotal")).append(" lượt gọi, ").append(ai.get("tokensInTotal")).append(" token vào, ")
                .append(ai.get("tokensOutTotal")).append(" token ra (")
                .append(estimated == 0 ? "do nhà cung cấp trả về" : estimated + " lượt phải ước lượng 4 ký tự một token").append("). Chi phí: ")
                .append(Boolean.TRUE.equals(ai.get("priceConfigured")) ? String.format("%.4f %s (tính theo đơn giá đã khai báo)", (Double) ai.get("cost"), ai.get("currency"))
                        : "chưa khai báo đơn giá nên chưa tính")
                .append(". Câu lệnh và câu trả lời của từng lượt được lưu, xem ở màn Agent.\n");
        b.append("\nSố liệu này chỉ là AI chạy TRONG hệ thống. Việc dùng công cụ AI khi làm đề tài (viết mã, soạn thảo) phải khai riêng.\n");
        b.append("\n## 5. Giới hạn đã biết\n\n");
        b.append("- Phát hiện tấn công theo mẫu và ngưỡng nên không bắt được mọi kiểu tấn công.\n");
        b.append("- Máy chủ không có khoá giải mã nên chỉ biết khoá bị phá khi ứng dụng của người đọc báo lỗi.\n");
        b.append("- Mô hình AI có thể phân tích sai; vì vậy nó chỉ gợi ý và người duyệt chịu trách nhiệm quyết định.\n");
        b.append("- Giới hạn số lượt tính chung cho cả máy chủ, không chia theo người dùng.\n");
        return b.toString();
    }
}
