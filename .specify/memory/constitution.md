# Hiến pháp dự án Đi Trốn (Project Constitution)

Các nguyên tắc dưới đây là ràng buộc bắt buộc cho mọi đặc tả, kế hoạch kỹ thuật, mã nguồn và kiểm thử trong kho mã `Di-Tron`.

## Nguyên tắc cốt lõi

### I. Server là nguồn sự thật duy nhất (Server-Side Authority)
- Mọi giá phòng, số đêm, phí dịch vụ, tỷ lệ hoa hồng, giảm giá voucher, trạng thái đơn, trạng thái thanh toán và quyền sở hữu **phải** được tính toán và xác minh lại phía máy chủ từ cơ sở dữ liệu.
- Trình duyệt chỉ gửi ý định thao tác và dữ liệu đầu vào; máy chủ bỏ qua hoặc từ chối mọi giá trị tính sẵn từ client.

### II. Phân tách nhiệm vụ & Đặc quyền tối thiểu (NIST SP 800-53 Rev. 5 AC-5, AC-6)
- Vai trò `admin` chỉ phục vụ quản trị nền tảng, kiểm duyệt, quản lý cấu hình, duyệt chủ nhà và điều tra sự cố. Tài khoản `admin` **không** được đặt phòng như khách hàng.
- Vai trò `owner` chỉ quản lý chỗ nghỉ, lịch khóa và đơn hàng thuộc sở hữu của chính mình; **không** được tự đặt phòng của mình.
- Mọi tài khoản tự đăng ký mới mặc định là `guest`. Quyền `owner` chỉ được cấp thông qua phê duyệt của `admin`; quyền `admin` chỉ khởi tạo qua script seed hoặc thao tác hệ thống.

### III. Bảo toàn dữ liệu giao dịch & Truy vết (Zero Hard-Delete on Financial Records)
- Không xóa cứng (`DELETE`) bản ghi `Order` hay `VoucherRedemption`.
- Không xóa cứng `Stay` đang có đơn hoạt động (`pending`/`confirmed`), không xóa cứng `Category` đang có `Stay` tham chiếu, và không xóa cứng `Voucher` đã từng được sử dụng (chỉ tắt `isActive` hoặc ẩn `hidden`).
- Mọi thao tác quan trọng, từ chối truy cập, sửa giá, xung đột lịch, thay đổi vai trò và hoàn tiền đều phải ghi vào nhật ký kiểm toán hai lớp (`Audit Log` JSONL, append-only) và tuyệt đối che ẩn mật khẩu, token, ảnh Base64.

### IV. Chống đặt trùng & Đồng bộ một nguồn logic
- Kiểm tra lịch trống (ngày khóa, khoảng đệm dọn phòng, đơn giữ chỗ còn hiệu lực) phải dùng chung một module helper phía máy chủ (`services/bookingUtils.js`) cho cả trang tìm kiếm, API lịch trống và API tạo đơn.
- Mọi thao tác tạo đơn, giữ/trả lượt voucher và tạo đánh giá phải được bọc khóa tuần tự (lock theo `stayId`, `voucherCode`, `orderId`) ở chế độ đơn tiến trình, và sẵn sàng thay bằng MongoDB Transaction / Redis lock khi mở rộng.

### V. Quyền riêng tư & Tiêu chuẩn bảo mật (OWASP ASVS v5.0, API Top 10 2023, NIST SP 800-63B-4, Luật 91/2025/QH15)
- Không trả thông tin cá nhân (`guestEmail`, `phone`, `ownerEmail`) trên các endpoint công khai cho người chưa đăng nhập.
- Mật khẩu mới tối thiểu 8 ký tự kèm chặn mật khẩu phổ biến/trùng email (khuyến nghị nâng lên ≥15 ký tự hoặc bật MFA khi đưa lên môi trường thật).
- Khi triển khai production, bắt buộc cấu hình `JWT_SECRET`, `ALLOWED_ORIGINS` và thông tin ngân hàng/email qua biến môi trường, không dùng giá trị fallback phát triển.

### VI. Dual-Database Adapter & Tương thích kiểm thử
- Mọi model mới (`Voucher`, `VoucherRedemption`, `SystemConfig`, `HostApplication`, ...) phải hoạt động song song trên cả **MongoDB Atlas (Mongoose)** và **File Database JSON (`services/fileDB.js`)**.
- Mọi thay đổi nghiệp vụ phải đi kèm ca kiểm thử tự động trong `scripts/security-test.js` chạy trên dữ liệu tạm cô lập và vượt qua `npm run build` trước khi gộp nhánh.

## Chuẩn cấu hình động
- Không hard-code lặp lại các tham số vận hành (phí dịch vụ/đêm, tỷ lệ hoa hồng sàn, giờ nhận/trả mặc định, thời gian đệm dọn phòng, thời hạn giữ chỗ đơn `pending`, danh sách voucher) giữa Frontend và Backend.
- Frontend phải đọc các cấu hình công khai và danh sách voucher/danh mục đang mở từ API Backend.

## Quy trình phát triển
1. Thiết kế đặc tả (`specs/<feature>/spec.md`) → Làm rõ → Lập task (`tasks.md`).
2. Triển khai từng task độc lập theo thứ tự phụ thuộc.
3. Chạy `npm run build` và `npm run test:security` xác nhận 100% PASS.
4. Cập nhật tài liệu báo cáo nếu thay đổi mô hình dữ liệu hoặc luồng nghiệp vụ chính.

**Version**: 1.0.0 | **Ratified**: 2026-12-20 | **Last Amended**: 2026-12-20
