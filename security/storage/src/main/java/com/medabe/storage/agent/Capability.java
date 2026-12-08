package com.medabe.storage.agent;

/**
 * QUYEN cua agent. Khong co quyen nao cho: doc/giai ma benh an, doi chinh sach ABE, xoa du lieu, tao tai khoan, doi vai tro, chay lenh he dieu hanh -
 * vi vay khong agent nao lam duoc nhung viec do (ke ca khi AI bi dan du).
 * stoppable = thao tac TAC DONG len he thong hoac gui du lieu ra ngoai: bi chan khi bam "dung khan cap". Quan sat va bao dong van chay.
 */
public enum Capability {
    DOC_SU_KIEN("Đọc sự kiện an ninh", false),
    DOC_NHAT_KY("Đọc nhật ký quản trị", false),
    DOC_THONG_TIN_KHOA("Đọc lịch sử bọc lại khoá (ai, lúc nào; không đọc được bệnh án)", false),
    DOC_SU_CO("Đọc sự cố", false),
    TAO_SU_CO("Ghi sự cố", false),
    GUI_CANH_BAO("Gửi cảnh báo khẩn cho người vận hành", false),
    DE_XUAT("Nêu đề xuất chờ người duyệt", false),
    TU_CHOI_YEU_CAU("Từ chối một yêu cầu web độc hại", true),
    KHOA_IP_TAM("Khoá tạm địa chỉ IP (tối đa 24 giờ)", true),
    KHOA_THIET_BI("Khoá thiết bị bất thường", true),
    TAT_DANG_KY_TU_DO("Tắt đăng ký thiết bị tự do", true),
    GOI_AI_BEN_NGOAI("Gửi dữ liệu đã che cho mô hình AI bên ngoài", true),
    THUC_THI_DA_DUYET("Thực thi hành động ĐÃ được Quản trị duyệt", true);

    public final String label;
    public final boolean stoppable;

    Capability(String label, boolean stoppable) { this.label = label; this.stoppable = stoppable; }
}
