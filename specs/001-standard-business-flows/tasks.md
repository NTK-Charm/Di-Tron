# Kế hoạch & Phân chia công việc — Chuẩn hóa luồng nghiệp vụ Đi Trốn

- **Đặc tả nghiệp vụ chuẩn (9 thực thể, 7 luồng):** [`spec.md`](./spec.md)
- **Nguyên tắc dự án (Constitution):** [`.specify/memory/constitution.md`](../../.specify/memory/constitution.md)
- **Tóm tắt phân công nhóm:** [`PHAN_CONG.md`](../../PHAN_CONG.md)

---

## Tổng quan phân công 4 thành viên

| Thành viên | Vai trò / Nhánh Git đề xuất | Phạm vi phụ trách chính |
|---|---|---|
| **Khương** (`[Họ tên Khương]`) | Nhóm trưởng · `feat/khuong-search-owner` | Khung web, Dual-DB, Docker/CI-CD, Tìm kiếm lọc ngày/khách, Danh mục động, Lịch trống, Giỏ hàng, Đặt phòng, Cổng Chủ nhà & khung Cổng Quản trị |
| **Kỳ** (`[MSSV]`) | Bảo mật & Nghiệp vụ chuẩn · `feat/security-hardening` | Chuẩn hóa nghiệp vụ, Bảo mật OWASP/NIST (RBAC+SoD, JWT, Rate Limit), `SystemConfig`, `Voucher` + `VoucherRedemption`, Hold TTL 30p, Ảnh chụp hoa hồng, Audit Log 2 lớp, Thiết kế lại giao diện, Kiểm thử tự động |
| **Lưu Thi Trung** (`49.01.104.159`) | Tài khoản & Đánh giá · `feat/trung-account-hostapp` | Đánh giá sau lưu trú (`Review`), đồng bộ `rating`/`reviewCount`, Trang tài khoản (`AccountPage`), Đổi mật khẩu, Đồng ý & Ẩn danh dữ liệu (Luật 91/2025/QH15), Đăng ký/Duyệt Chủ nhà (`HostApplication`) |
| **Lê Minh Khang** (`[MSSV]`) | Đơn hàng, Hoàn tiền & Email · `feat/khang-orders-refund-mail` | Email tự động Nodemailer (mọi trạng thái đơn), Quản lý đơn (`OrdersPage`), Chính sách hủy trước giờ nhận, Hoàn tiền (`refund_pending → refunded`), Hóa đơn VAT, Thông tin & huy hiệu chủ nhà (ẩn email khi chưa đăng nhập) |

---

## Đã hoàn thành sẵn trong codebase (theo đúng người phụ trách)

- [x] **[Khương]** Dựng khung React/Vite/Express, Dual-DB MongoDB/JSON, Docker/CI-CD, tìm kiếm, lịch trống 15 phút (đệm 2h), giỏ hàng, đặt phòng, cổng Chủ nhà và Quản trị
- [x] **[Khương]** Lọc lịch trống & số khách ngay ở `GET /api/stays`; chặn xóa cứng `Stay` có đơn hoạt động (`409`), chặn xóa `Category` đang dùng (`409`), chặn khóa `blockedDates` ảo hoặc đè lên đơn
- [x] **[Kỳ]** Bắt buộc đăng nhập đặt phòng, phân quyền RBAC + SoD (chặn `admin` đặt phòng `403`, chặn chủ nhà tự đặt phòng mình, chặn tự đăng ký `owner`/`admin`), khóa tài khoản & `logout-all` thu hồi JWT tức thì
- [x] **[Kỳ]** Chính sách mật khẩu ≥8 + blocklist, `admin` tạo tài khoản `guest`/`owner` & cấp/hạ quyền, tính giá phía server, khóa chống đặt trùng, Audit Log 2 lớp, thiết kế lại 100% giao diện web, bộ test tự động 16/16 PASS
- [x] **[Lưu Thi Trung]** Chức năng đánh giá chỗ nghỉ (`Review`) chỉ cho đơn `completed`, chống gửi trùng, kiểm duyệt và tự động đồng bộ `Stay.rating` & `Stay.reviewCount`; trang tài khoản cá nhân (`AccountPage`)
- [x] **[Lê Minh Khang]** Email tự động Nodemailer theo trạng thái đơn (chống Header Injection), quản lý đơn (`OrdersPage`), chặn hủy sau giờ nhận phòng, luồng `paid` → `refund_pending` → `refunded` (`PUT /api/orders/:id/refund`), chặn xóa cứng `Order` (`405`), ẩn `ownerEmail` khi chưa đăng nhập

---

## Phase 1: Cấu hình sàn động (`SystemConfig`) & Danh mục động

- [x] **T001** **[Kỳ]** Tạo `models/SystemConfig.js` (Dual-DB Adapter) + bổ sung collection `systemConfigs` trong `services/fileDB.js`
- [x] **T002** **[Kỳ]** Tạo `routes/configRoutes.js` (`GET /api/config` công khai phần vận hành; `PUT /api/admin/config` chỉ `admin`, validate giá trị hợp lý, ghi log `CONFIG_UPDATED`) và gắn vào `server.js`
- [x] **T003** **[Kỳ]** Thay hard-code `SERVICE_FEE_PER_NIGHT`, `CLEANING_BUFFER_MINUTES`, `14:00`/`11:00` trong `services/bookingUtils.js`, `routes/orderRoutes.js`, `routes/stayRoutes.js`, `services/mailService.js` bằng hàm đọc `SystemConfig`
- [ ] **T004** **[Khương]** [P] Cập nhật `SearchPage` và `CategoriesPage` (`client/src/App.jsx`) tải dropdown `Loại hình` động từ `GET /api/categories` và tải `config` từ `GET /api/config` (bỏ hard-code `50000`, `0.1`, `14:00`, `11:00`)
- [x] **T005** **[Kỳ]** [P] Thêm mục **Cấu hình sàn** trong `AdminPage` để `admin` chỉnh phí dịch vụ, % hoa hồng, giờ nhận/trả mặc định, khoảng đệm dọn phòng và thời gian giữ chỗ `pending` / `codHoldHours`

## Phase 2: Hệ thống Voucher động (`Voucher` + `VoucherRedemption`)

- [x] **T006** **[Kỳ]** Tạo `models/Voucher.js` và `models/VoucherRedemption.js` (Dual-DB Adapter) + cập nhật `services/fileDB.js` (seed sẵn mã khởi tạo có hạn dùng, `maxDiscountAmount`, `usageLimitPerUser`, không còn hard-code)
- [x] **T007** **[Kỳ]** Tạo `services/voucherService.js` (khóa `withVoucherLock`, hàm `validateVoucher`, `reserveVoucherForOrder`, `markVoucherUsed`, `releaseVoucherForOrder`, chặn `% > 50%`)
- [x] **T008** **[Kỳ]** Tạo `routes/voucherRoutes.js` (`GET /api/vouchers`, `POST /api/vouchers/validate`, `POST/PUT/PATCH /api/admin/vouchers` chỉ `admin`, chặn xóa cứng mã đã có lượt dùng) và gắn vào `server.js`
- [x] **T009** **[Kỳ]** Tích hợp `voucherService` vào `routes/orderRoutes.js` (giữ lượt `reserved` khi `POST /api/orders`, chuyển `used` khi `confirmed`/`completed`, hoàn lượt `released` khi `cancelled`/`expired`, ghi Audit Log `VOUCHER_*`)
- [x] **T010** **[Kỳ]** [P] Cập nhật `VouchersPage` & `BookingPage` gọi `GET /api/vouchers` và `POST /api/vouchers/validate` (bỏ hoàn toàn `AVAILABLE_VOUCHERS` hard-code)
- [x] **T011** **[Kỳ]** [P] Thêm mục **Quản lý Voucher** (CRUD, bật/tắt, xem số lượt đã dùng) trong `AdminPage`

## Phase 3: Giữ chỗ 30 phút (`Hold TTL`), Ảnh chụp hoa hồng & Email/Hoàn tiền

- [x] **T012** **[Kỳ]** Cập nhật `models/Order.js` thêm `roomSubtotal`, `expiresAt`, `expiredAt`, `serviceFee`, `commissionRate`, `commissionAmount`, `hostNetAmount` và trạng thái `'expired'`
- [x] **T013** **[Kỳ]** Viết `expireStalePendingOrders()` trong `services/orderExpiry.js`: tự chuyển đơn `pending` quá `expiresAt` (chuyển khoản 30p, COD `min(24h, checkin)`) → `expired`, gọi `releaseVoucherForOrder`, ghi `ORDER_HOLD_EXPIRED`; gọi lazy khi đọc lịch trống/đơn và chạy `setInterval` mỗi 60 giây trong `server.js`
- [x] **T014a** **[Kỳ]** Cập nhật `routes/orderRoutes.js` tính & lưu bất biến `roomSubtotal`, `serviceFee`, `commissionRate`, `commissionAmount`, `hostNetAmount` (hoa hồng tính trên `netRoomRevenue = roomSubtotal - discountAmount`) lúc tạo đơn
- [ ] **T014b** **[Khương]** [P] Cập nhật `OwnerPage` (`client/src/App.jsx`) hiển thị doanh thu gộp, hoa hồng và phần thực nhận trực tiếp từ `order.hostNetAmount` / `order.commissionAmount` (bỏ nhân cứng `0.9` / `0.1`)
- [ ] **T015a** **[Lê Minh Khang]** [P] Hiển thị đồng hồ/hạn giữ chỗ 30 phút và chính sách hủy trước giờ nhận trên `OrdersPage` & `BookingPage` (hộp thoại VietQR), kiểm tra đồng bộ hóa đơn VAT và hiển thị trạng thái `expired` / `refund_pending` / `refunded`
- [ ] **T015b** **[Lê Minh Khang]** [P] Bổ sung mẫu email tự động trong `services/mailService.js` cho sự kiện đơn hết hạn giữ chỗ (`expired`) và xác nhận đã hoàn tiền (`refunded`)

## Phase 4: Duyệt Chủ nhà (`HostApplication`) & Bảo vệ dữ liệu cá nhân (Luật 91/2025/QH15)

- [ ] **T016** **[Lưu Thi Trung]** Tạo `models/HostApplication.js` (Dual-DB Adapter) + `routes/hostAppRoutes.js` (`guest` gửi đơn `POST /api/host-applications`, xem trạng thái của mình, `admin` duyệt/từ chối kèm lý do → đổi role `owner`, tăng `tokenVersion`, ghi `HOST_APP_*`) và gắn vào `server.js`
- [x] **T017** **[Lưu Thi Trung]** Thêm `PUT /api/auth/password` (đổi mật khẩu theo `validateNewPassword`, tự tăng `tokenVersion`, ghi `USER_PASSWORD_CHANGED`) và `POST /api/auth/account/delete` (ẩn danh PII trên `User`, giữ nguyên `Order`, ghi `USER_ACCOUNT_ANONYMIZED`) vào `routes/authRoutes.js` + lưu `consentAt`, `consentVersion` trên `models/User.js`
- [x] **T018** **[Lưu Thi Trung]** Cập nhật giao diện: checkbox đồng ý chính sách dữ liệu khi đăng ký (`AccountPage`), form đổi mật khẩu, nút yêu cầu ẩn danh tài khoản, form **Đăng ký trở thành Chủ nhà** (`AccountPage`) và mục **Duyệt yêu cầu Chủ nhà** trong `AdminPage`

## Phase 5: Kiểm thử tự động, Vệ sinh log & Nghiệm thu

- [x] **T019** **[Kỳ]** [P] Mở rộng `scripts/security-test.js`: kiểm thử cấu hình động & bất biến hoa hồng trên `Order`, race condition lượt cuối cùng của `Voucher`, hoàn lượt khi hủy/hết hạn, `expireStalePendingOrders`, cách ly `/bb-mcp` và xác minh đủ sự kiện Audit Log mới (21/21 PASS)
- [x] **T020** **[Kỳ]** [P] Cập nhật `server.js` giới hạn `app.use('/api', sanitizeInput)` để request ngoài `/api` (như `/bb-mcp`) không gây nhiễu Audit Log
- [ ] **T021** **[Cả nhóm / Kỳ chủ trì]** Chạy `npm run build` và `npm run test:security` PASS 100%, rà soát giao diện desktop + mobile và khớp số liệu kiểm thử với tài liệu Google Docs
