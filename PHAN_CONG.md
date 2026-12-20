# Phân công công việc nhóm — Đồ án Website Đi Trốn

Tài liệu phân chia nhiệm vụ thống nhất cho 4 thành viên theo đúng đặc tả nghiệp vụ chuẩn (9 thực thể, 7 luồng nghiệp vụ) tại:
- Đặc tả chuẩn: [`specs/001-standard-business-flows/spec.md`](./specs/001-standard-business-flows/spec.md)
- Checklist chi tiết từng mã công việc (T001–T021): [`specs/001-standard-business-flows/tasks.md`](./specs/001-standard-business-flows/tasks.md)
- Quy tắc cốt lõi dự án: [`.specify/memory/constitution.md`](./.specify/memory/constitution.md)

---

## 1. Bảng phân công tổng quan (đồng bộ với Trang 1 Google Docs)

| Tên thành viên | Đóng góp đồ án | Ghi chú |
|---|---|---|
| `[Họ tên Khương] ([MSSV])` | Dựng khung web, lưu trữ kép MongoDB/JSON, Docker/CI-CD; xây dựng tìm kiếm lọc ngày/khách, danh mục động, lịch trống 15 phút (đệm 2 tiếng), giỏ hàng, đặt phòng, cổng Chủ nhà và khung cổng Quản trị | Nhóm trưởng (100%) |
| `Kỳ ([MSSV])` | Chuẩn hóa nghiệp vụ và triển khai bảo mật (phân quyền 4 vai trò tách quyền SoD, JWT thu hồi phiên, chống sửa giá/đặt trùng/XSS/Rate Limit); xây dựng Voucher động (giữ/hoàn lượt), Cấu hình sàn động, giữ chỗ 30 phút (Hold TTL), ảnh chụp hoa hồng, Audit Log 2 lớp, thiết kế lại giao diện và kiểm thử tự động | 100% |
| `Lưu Thi Trung (49.01.104.159)` | Xây dựng đánh giá sau lưu trú (chống gửi trùng, kiểm duyệt, tự đồng bộ điểm sao); xây dựng trang tài khoản cá nhân, đổi mật khẩu thu hồi phiên, đồng ý và ẩn danh dữ liệu cá nhân (Luật 91/2025/QH15) và luồng đăng ký/duyệt Chủ nhà | 100% |
| `Lê Minh Khang ([MSSV])` | Xây dựng email tự động theo trạng thái đơn (chống Header Injection); xây dựng quản lý đơn đặt, chính sách hủy trước giờ nhận, luồng hoàn tiền (`refund_pending → refunded`), xuất hóa đơn VAT và hiển thị thông tin/huy hiệu chủ nhà (ẩn email khi chưa đăng nhập) | 100% |

---

## 2. Chi tiết phần việc & phạm vi file của từng thành viên

### 1) Khương — Khung nền, Tìm kiếm, Danh mục & Cổng Chủ nhà
- **Nhánh làm việc:** `feat/khuong-search-owner`
- **Đã hoàn thành:**
  - Khung Frontend React/Vite, Backend Express, Dual-DB Adapter (MongoDB Atlas / File JSON), Docker & CI/CD.
  - Luồng tìm kiếm, lọc theo ngày & số khách (`GET /api/stays`), lịch trống 15 phút (đệm 2 tiếng), giỏ hàng, đặt phòng, cổng Chủ nhà (`OwnerPage`), khung cổng Quản trị (`AdminPage`).
  - Chặn xóa cứng `Stay` đang có đơn hoạt động (`409`), chặn xóa `Category` đang dùng (`409`), chặn khóa `blockedDates` đè đơn.
- **Phần cần hoàn thiện (`tasks.md`):**
  - **T004:** Nạp động dropdown `Loại hình` trên `SearchPage`/`CategoriesPage` từ `GET /api/categories` và đọc cấu hình động từ `GET /api/config` (`client/src/App.jsx`, `client/src/api.js`).
  - **T014b:** Cập nhật `OwnerPage` hiển thị doanh thu gộp, hoa hồng và phần thực nhận từ `order.commissionAmount` / `order.hostNetAmount` thay vì nhân cứng `0.1` / `0.9`.

### 2) Kỳ — Nghiệp vụ chuẩn, Bảo mật, Voucher động, Hold TTL, Giao diện & Kiểm thử
- **Nhánh làm việc:** `feat/security-hardening`
- **Đã hoàn thành:**
  - Lớp bảo mật API chuẩn OWASP/NIST (JWT kèm `tokenVersion`, RBAC + SoD cấm `admin` đặt phòng, chặn tự đặt phòng mình, chặn tự đăng ký `owner`/`admin`, `admin` tạo tài khoản & cấp quyền, Rate Limit 3 mức, sanitize đầu vào, chống sửa giá/đặt trùng).
  - Audit Log 2 lớp (`services/auditLogger.js`), thiết kế lại 100% giao diện web (`client/src/styles.css`, `account.css`, `reviews.css`, `index.html`) và bộ test tự động 16/16 PASS.
- **Phần cần hoàn thiện (`tasks.md`):**
  - **T001–T003, T005:** `models/SystemConfig.js`, `routes/configRoutes.js`, bỏ toàn bộ hard-code phí/hoa hồng/giờ/đệm, thêm tab **Cấu hình sàn** trong `AdminPage`.
  - **T006–T011:** `models/Voucher.js`, `models/VoucherRedemption.js`, `services/voucherService.js` (`withVoucherLock`, chặn `> 50%`), `routes/voucherRoutes.js`, tích hợp vào `orderRoutes.js`, cập nhật `VouchersPage`/`BookingPage` và tab **Quản lý Voucher** trong `AdminPage`.
  - **T012, T013, T014a:** Mở rộng `models/Order.js` (`expiresAt`, `serviceFee`, `commissionRate`, `commissionAmount`, `hostNetAmount`, `expired`), viết `services/orderExpiry.js` (Hold TTL 30 phút) và chụp bất biến tài chính khi tạo đơn.
  - **T019–T021:** Giới hạn `sanitizeInput` trong `/api`, mở rộng `scripts/security-test.js` bao phủ đủ 9 thực thể/7 luồng, nghiệm thu `npm run build` & `npm run test:security`.

### 3) Lưu Thi Trung (`49.01.104.159`) — Đánh giá, Tài khoản, Quyền dữ liệu & Duyệt Chủ nhà
- **Nhánh làm việc:** `feat/trung-account-hostapp`
- **Đã hoàn thành:**
  - Chức năng đánh giá chỗ nghỉ (`models/Review.js`, `routes/reviewRoutes.js`, `client/src/reviews/StayReviews.jsx`), chỉ cho đơn `completed`, khóa chống gửi trùng và đồng bộ tự động `Stay.rating`, `Stay.reviewCount`.
  - Trang tài khoản cá nhân (`AccountPage`, ảnh đại diện, đăng xuất mọi thiết bị).
- **Phần cần hoàn thiện (`tasks.md`):**
  - **T016:** `models/HostApplication.js` + `routes/hostAppRoutes.js` (`guest` gửi hồ sơ xin làm Chủ nhà, `admin` duyệt/từ chối kèm lý do, tự đổi role → `owner` và tăng `tokenVersion`).
  - **T017:** `PUT /api/auth/password` (đổi mật khẩu, tăng `tokenVersion`), `POST /api/auth/account/delete` (ẩn danh PII trên `User`, giữ nguyên `Order`) và lưu `consentAt`/`consentVersion` khi đăng ký.
  - **T018:** UI checkbox đồng ý chính sách dữ liệu, form đổi mật khẩu, ẩn danh dữ liệu, form xin làm Chủ nhà (`AccountPage`) và mục duyệt Chủ nhà (`AdminPage`).

### 4) Lê Minh Khang — Đơn đặt, Hoàn tiền, Email tự động & Liên hệ Chủ nhà
- **Nhánh làm việc:** `feat/khang-orders-refund-mail`
- **Đã hoàn thành:**
  - Email tự động qua Nodemailer (`services/mailService.js`, chống Header Injection).
  - Quản lý đơn (`OrdersPage`), popup chi tiết, chặn hủy sau giờ nhận phòng, luồng `paid → refund_pending → refunded` (`PUT /api/orders/:id/refund`), chặn xóa cứng đơn (`405`) và ẩn `ownerEmail` khi chưa đăng nhập.
- **Phần cần hoàn thiện (`tasks.md`):**
  - **T015a:** Hiển thị hạn giữ chỗ 30 phút (countdown/mốc hết hạn) và chính sách hủy trước giờ nhận trên `OrdersPage` & `BookingPage` (VietQR), rà soát hiển thị trạng thái `expired` / `refund_pending` / `refunded` và thông tin hóa đơn VAT.
  - **T015b:** Bổ sung mẫu email tự động trong `services/mailService.js` khi đơn quá hạn giữ chỗ (`expired`) và khi đã hoàn tiền (`refunded`).

---

## 3. Thứ tự ghép nhánh (Merge Order) & Quy chuẩn kiểm tra

1. **Bước 1 (Nền tảng — Kỳ merge trước):** Phase 1 (`SystemConfig`) + Phase 2 (`Voucher`) + Phase 3 backend (`Order` schema & `orderExpiry.js`).
2. **Bước 2 (Song song 3 nhánh trên nền Bước 1):**
   - Khương: `T004`, `T014b`
   - Lưu Thi Trung: `T016`, `T017`, `T018`
   - Lê Minh Khang: `T015a`, `T015b`
3. **Bước 3 (Nghiệm thu chung):** Chạy đầy đủ kiểm tra trước khi merge vào nhánh chính:
   ```powershell
   npm run build
   npm run test:security
   ```
   Cả hai lệnh phải **PASS 100%** và không phát sinh dữ liệu rác trong `data/*.json`.
