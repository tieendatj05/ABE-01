package com.medabe.storage.agent;

import static com.medabe.storage.agent.Capability.*;

import java.util.EnumSet;
import java.util.Set;

/**
 * KHAI BAO tung agent: tac vu, quyen, ai phe duyet, pham vi, dieu kien dung. Day la NGUON DUY NHAT: AgentGovernor cuong che theo bang nay
 * va bao cao (AgentReport) cung sinh tu bang nay, nen tai lieu khong the lech voi hanh vi.
 */
public enum AgentDef {
    DIEU_PHOI("Agent điều phối", false,
            "Gom dấu hiệu từ các agent khác thành sự cố, gửi cảnh báo khẩn, nêu đề xuất xử lý",
            "Không cần phê duyệt vì không thay đổi hệ thống",
            "Sự kiện an ninh và vài loại dòng nhật ký (khoá đăng nhập, đọc bất thường, dồn yêu cầu cấp lại mật khẩu)",
            "Dừng tạo thêm khi vượt số sự cố/đề xuất mỗi giờ; tắt riêng ở màn Agent",
            EnumSet.of(DOC_SU_KIEN, DOC_NHAT_KY, TAO_SU_CO, GUI_CANH_BAO, DE_XUAT)),
    CANH_GAC_WEB("Agent canh gác web", false,
            "Phát hiện tấn công web theo mẫu và hành vi, từ chối yêu cầu, khoá tạm địa chỉ tấn công",
            "Tự động trong phạm vi; Quản trị mở khoá được bất cứ lúc nào. Khoá lâu hơn 24 giờ phải được duyệt",
            "Yêu cầu HTTP tới máy chủ; không khoá máy chủ, danh sách cho phép và thành phần nội bộ có token",
            "Dừng khẩn cấp hoặc tắt agent: chuyển sang chỉ ghi nhận và gỡ mọi lệnh khoá. Khoá quá nhiều IP trong 10 phút: ngừng khoá thêm và báo người vận hành",
            EnumSet.of(DOC_SU_KIEN, TU_CHOI_YEU_CAU, KHOA_IP_TAM, GUI_CANH_BAO)),
    BAO_VE_THIET_BI("Agent bảo vệ thiết bị", false,
            "Phát hiện thiết bị bất thường (giải mã hỏng liên tiếp, dò quyền, đăng ký hàng loạt, lạm dụng phá-vỡ-kính) và nhật ký quản trị bị sửa",
            "Tự động trong phạm vi; Quản trị mở lại thiết bị",
            "Thiết bị đăng ký kiểu cũ và công tắc đăng ký tự do",
            "Dừng khẩn cấp hoặc tắt agent: chỉ báo, không khoá; vượt số thiết bị khoá mỗi giờ thì ngừng khoá",
            EnumSet.of(DOC_SU_KIEN, DOC_NHAT_KY, KHOA_THIET_BI, TAT_DANG_KY_TU_DO, GUI_CANH_BAO)),
    GIAM_SAT_TOAN_VEN("Agent giám sát toàn vẹn khoá", false,
            "Khi ứng dụng báo không giải mã được: lần ra ai vừa bọc lại khoá, lập sự cố, đề xuất khôi phục",
            "Không tự sửa; mọi đề xuất do Quản trị duyệt",
            "Chỉ thông tin về lần bọc lại khoá (tài khoản, thời điểm); máy chủ không có khoá giải mã",
            "Tắt riêng ở màn Agent; vượt số sự cố/đề xuất mỗi giờ thì ngừng",
            EnumSet.of(DOC_SU_KIEN, DOC_THONG_TIN_KHOA, TAO_SU_CO, DE_XUAT)),
    PHAN_TICH("Agent phân tích (AI)", true,
            "Giải thích sự cố bằng tiếng Việt và gợi ý một hành động trong danh sách cho phép (dùng mô hình AI nếu được bật, nếu không thì dùng luật)",
            "Chỉ gợi ý; Quản trị duyệt. Đối tượng của hành động do mã chương trình ấn định, mô hình không chọn được",
            "Loại, mức độ, số lần và dấu hiệu của sự cố đã che địa chỉ/tài khoản/mã; không có bệnh án, mật khẩu, khoá",
            "Hết lượt/giờ, lượt/ngày hoặc token/ngày; 3 lỗi liên tiếp thì nghỉ 15 phút; dừng khẩn cấp",
            EnumSet.of(DOC_SU_CO, GOI_AI_BEN_NGOAI, DE_XUAT)),
    UNG_PHO("Agent ứng phó", false,
            "Thực thi đúng hành động đã được duyệt rồi ghi kết quả",
            "Bắt buộc một Quản trị (đã xác thực 2 bước) duyệt từng hành động kèm lý do; không tự duyệt việc lên chính mình",
            "Chỉ 5 hành động: khoá IP 7 ngày, hạn chế tài khoản, khôi phục khoá của header, khôi phục khoá của bản ghi, tắt truy cập từ xa",
            "Đề xuất quá hạn thì huỷ; đối tượng đã đổi sau khi đề xuất thì từ chối; vượt số hành động/giờ; dừng khẩn cấp",
            EnumSet.of(THUC_THI_DA_DUYET));

    public final String label;
    public final boolean usesLlm;
    public final String task;
    public final String approver;
    public final String scope;
    public final String stopConditions;
    private final Set<Capability> capabilities;

    AgentDef(String label, boolean usesLlm, String task, String approver, String scope, String stopConditions, Set<Capability> capabilities) {
        this.label = label; this.usesLlm = usesLlm; this.task = task; this.approver = approver; this.scope = scope;
        this.stopConditions = stopConditions; this.capabilities = capabilities;
    }

    public boolean has(Capability c) { return capabilities.contains(c); }
    public Set<Capability> capabilities() { return EnumSet.copyOf(capabilities); }
}
