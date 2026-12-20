# Đặc tả luồng nghiệp vụ chuẩn — Hệ thống Đi Trốn

**Feature Branch**: `feat/standard-business-flows`
**Created**: 2026-12-20
**Status**: Draft (Chờ duyệt trước khi triển khai các phần mở rộng)
**Input**: Thiết kế chuẩn toàn bộ luồng nghiệp vụ cho sàn đặt phòng homestay/villa marketplace Đi Trốn theo chuẩn mới nhất (OWASP ASVS v5.0, OWASP API Top 10 2023, NIST SP 800-53 Rev. 5, NIST SP 800-63B-4, Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15).

---

## 1. Tác nhân & Ma trận phân quyền (RBAC + SoD)

| Nghiệp vụ | Khách vãng lai (Anon) | Khách hàng (`guest`) | Chủ nhà (`owner`) | Quản trị viên (`admin`) |
|---|---|---|---|---|
| Xem danh sách / chi tiết phòng, lịch trống (không PII) | Có | Có | Có | Có |
| Xem email liên hệ chủ nhà | Không | Có | Có | Có |
| Xem danh sách voucher đang hoạt động | Có | Có | Không (chỉ xem) | Có (toàn quyền) |
| Đăng ký tài khoản mới (`guest`) | Có | Không | Không | Không |
| Gửi yêu cầu nâng cấp thành Chủ nhà | Không | Có | Không | Không |
| Đặt phòng / áp voucher / hủy đơn trước giờ nhận | Không | Có | Có (trừ phòng mình) | **Không** (SoD) |
| Viết / sửa / xóa đánh giá của chính mình (`completed`) | Không | Có | Có (khi ở phòng khác) | **Không** |
| Thêm / sửa / ẩn phòng, khóa lịch, duyệt/hoàn thành/hoàn tiền đơn của mình | Không | Không | Có | Không (chỉ kiểm duyệt) |
| Duyệt yêu cầu Chủ nhà, tạo tài khoản `guest`/`owner`, khóa/mở khóa, cấp/hạ quyền | Không | Không | Không | Có |
| CRUD `Category`, `Voucher`, `SystemConfig` | Không | Không | Không | Có |
| Gỡ phòng vi phạm (ẩn/xóa nếu không có đơn active), xóa đánh giá vi phạm | Không | Không | Không | Có |
| Xem / lọc / xuất Nhật ký kiểm toán (`.jsonl`) | Không | Không | Không | Có |

---

## 2. Bảy luồng nghiệp vụ chuẩn (End-to-End)

### Luồng 1: Tài khoản, Bảo mật phiên & Duyệt Chủ nhà (Onboarding / KYC)

```mermaid
flowchart LR
    A["Khách đăng ký"] --> B["Kiểm tra email & mật khẩu >= 8, chặn mật khẩu yếu"]
    B --> C["Tạo tài khoản guest + tick đồng ý chính sách dữ liệu"]
    C --> D{"Muốn đăng phòng?"}
    D -- "Không" --> E["Dùng tính năng Khách hàng"]
    D -- "Có" --> F["Gửi HostApplication (tên cơ sở, SĐT, địa chỉ, mô tả)"]
    F --> G{"Admin duyệt?"}
    G -- "Từ chối" --> H["Ghi lý do + trạng thái rejected"]
    G -- "Chấp thuận" --> I["Đổi role -> owner, tăng tokenVersion, ghi Audit Log"]
```

- **Hiện trạng đã có**: chặn tự đăng ký `owner`/`admin`, kiểm tra mật khẩu ≥8 ký tự + blocklist, `admin` tạo tài khoản `guest`/`owner`, cấp/hạ quyền `PUT /api/auth/users/:id/role`, khóa/mở khóa thu hồi JWT tức thì, `logout-all`.
- **Cần bổ sung để đạt chuẩn 100%**:
  - Bảng `HostApplication` + form *"Đăng ký trở thành Chủ nhà"* cho `guest` và màn hình duyệt/từ chối cho `admin`.
  - Checkbox đồng ý **Điều khoản & Chính sách bảo vệ dữ liệu cá nhân** khi đăng ký (Luật 91/2025/QH15) + chức năng **Yêu cầu xóa/ẩn danh tài khoản** (anonymize PII trên `User`, giữ nguyên bản ghi lịch sử giao dịch `Order` để đối soát).
  - Chức năng **Đổi mật khẩu** khi đang đăng nhập (tự tăng `tokenVersion` đá phiên cũ).

---

### Luồng 2: Cấu hình sàn, Danh mục & Quản lý Chỗ nghỉ

- **Nguồn cấu hình động (`SystemConfig`)** thay toàn bộ hard-code giữa FE/BE:
  - `serviceFeePerNight` (mặc định `50000`)
  - `platformCommissionRate` (mặc định `0.10`, 10%)
  - `defaultCheckinTime` (`"14:00"`), `defaultCheckoutTime` (`"11:00"`)
  - `cleaningBufferMinutes` (`120`)
  - `pendingHoldMinutes` (`30` phút giữ chỗ chuyển khoản chưa xác minh)
  - `amenitiesCatalog` (mã, nhãn tiếng Việt, icon)
- **Danh mục (`Category`)**: `SearchPage`, `CategoriesPage` và `OwnerPage` đều tải động từ `GET /api/categories` (bỏ dropdown hard-code trên `SearchPage`). Cấm xóa `Category` đang được `Stay` tham chiếu (`409`).
- **Chỗ nghỉ (`Stay`)**:
  - Trạng thái: `draft` → `active` ⇄ `hidden` (xóa cứng chỉ được phép khi **không** có đơn `pending`/`confirmed`, ngược lại trả `409` và gợi ý chuyển sang `hidden`).
  - Lịch khóa (`blockedDates`): kiểm tra ngày lịch thật (`validDate`), chặn khóa ngày mới đè lên đơn đang hoạt động (`409`).
  - Bảo vệ PII: ẩn `ownerEmail` khi người xem chưa đăng nhập.
  - Chuẩn hóa dữ liệu địa điểm (`place`): bỏ khoảng trắng thừa để không trùng *"Vũng tàu"* vs *"Vũng Tàu"*.

---

### Luồng 3: Tìm kiếm & Kiểm tra phòng trống

- Đồng bộ **1 nguồn hàm duy nhất** (`services/bookingUtils.js`) cho:
  1. `GET /api/stays?destination=&type=&checkin=&checkout=&guests=&minPrice=&maxPrice=`
  2. `GET /api/stays/:id/availability` (chỉ trả `blockedDates` và `bookedSlots`, không trả PII)
  3. `POST /api/orders` (tái kiểm tra bên trong `withStayLock(stayId)`)
- **Điều kiện hợp lệ**:
  - `checkin >= todayVietnamKey()`, `checkout > checkin`.
  - Không trùng bất kỳ ngày nào trong `blockedDates`.
  - Với mọi đơn chưa hủy **và chưa hết hạn giữ chỗ (`expiresAt`)** của chỗ nghỉ:
    `requestedStart >= existingEnd + cleaningBufferMinutes` **hoặc** `requestedEnd + cleaningBufferMinutes <= existingStart`.
  - `guestCount <= resolveMaxGuests(stay)`.

---

### Luồng 4: Nghiệp vụ Voucher động (Thiết kế mới từ đầu)

Thay thế hoàn toàn `SERVER_VOUCHERS` / `AVAILABLE_VOUCHERS` hard-code bằng hai thực thể **`Voucher`** và **`VoucherRedemption`**:

```mermaid
flowchart TD
    A["Admin tạo/cấu hình Voucher (code, %, maxDiscount, minOrder, validFrom..To, totalLimit, perUserLimit)"] --> B["Khách xem tại /vouchers hoặc nhập ở Checkout"]
    B --> C["POST /api/vouchers/validate (xem trước mức giảm phía server)"]
    C --> D{"Hợp lệ?"}
    D -- "Không" --> E["Trả lý do cụ thể: hết hạn / chưa đủ đơn tối thiểu / hết lượt / sai loại hình"]
    D -- "Có" --> F["Khách xác nhận đặt đơn: POST /api/orders"]
    F --> G["Khóa voucherCode -> kiểm tra lại toàn bộ điều kiện"]
    G --> H["Tạo Order + ghi VoucherRedemption (status: reserved)"]
    H --> I{"Kết cục đơn?"}
    I -- "confirmed / completed" --> J["VoucherRedemption -> used"]
    I -- "cancelled / expired (hết Hold TTL)" --> K["VoucherRedemption -> released (hoàn lượt tự động)"]
```

- **Trường dữ liệu `Voucher`**:
  - `code` (duy nhất, in hoa, 4–24 ký tự `[A-Z0-9_-]`)
  - `title`, `description`
  - `discountType`: `'percent' | 'fixed'`
  - `discountValue`: số dương (nếu `percent`: 1–50%, **chặn tạo mã 100%** kiểu `CHILL100` để chống rủi ro cấu hình nhầm!)
  - `maxDiscountAmount`: trần giảm giá (ví dụ tối đa `500000`đ khi giảm 10%)
  - `minOrderValue`: giá trị phòng tối thiểu để áp dụng
  - `applicableTypes`: mảng `Category.name` (rỗng = mọi loại hình)
  - `validFrom`, `validTo` (ISO Date)
  - `usageLimitTotal` (null = không giới hạn, hoặc số nguyên dương)
  - `usageLimitPerUser` (mặc định `1`)
  - `isActive`: boolean
- **Trường dữ liệu `VoucherRedemption`** (chống race condition vượt quota & truy vết):
  - `voucherId`, `voucherCode`, `orderId` (duy nhất), `userId`, `discountAmount`, `status` (`reserved | used | released`), `createdAt`, `updatedAt`.
- **Quy tắc chống gian lận**:
  - Client **không** được tự tính `discountAmount`; luôn xem trước qua `POST /api/vouchers/validate` và tái tính trong `POST /api/orders` dưới khóa `withVoucherLock(code)`.
  - Mỗi đơn áp tối đa **1** voucher. Không áp giảm trên phí dịch vụ.
  - Khi đơn bị hủy hoặc hết hạn giữ chỗ (`expired`), hệ thống tự chuyển `VoucherRedemption` sang `released` để trả lại lượt dùng cho khách.
  - Không xóa cứng `Voucher` đã có bản ghi `VoucherRedemption` (chỉ tắt `isActive: false`).

---

### Luồng 5: Đặt phòng, Giữ chỗ (Hold TTL), Thanh toán & Hủy/Hoàn tiền

```mermaid
stateDiagram-v2
    [*] --> pending : Chuyển khoản / COD
    [*] --> confirmed : Thẻ sandbox (thanh toán tức thì)
    pending --> confirmed : Chủ nhà duyệt (+ đối soát chuyển khoản)
    pending --> cancelled : Khách hủy trước giờ nhận / Chủ nhà từ chối / Admin hủy
    pending --> expired : Quá 30 phút chưa xác nhận (chuyển khoản)
    confirmed --> completed : Chủ nhà xác nhận trả phòng
    confirmed --> cancelled : Khách hủy trước giờ nhận / Chủ nhà hủy / Admin hủy
    completed --> [*]
    cancelled --> [*]
    expired --> [*]
```

- **Trạng thái thanh toán (`paymentStatus`) đi kèm**:
  - `Chuyển khoản ngân hàng`: `reported_pending_verification` → (`confirmed` → `paid`) | (`cancelled`/`expired` → `not_required` hoặc `refund_pending` nếu đã thu)
  - `COD`: `unpaid` → (`completed` → `paid`) | (`cancelled` → `not_required`)
  - `Thanh toán sandbox`: `paid` → (`cancelled` → `refund_pending` → chủ nhà/admin bấm **Đã hoàn tiền** → `refunded`)
- **Lưu ảnh chụp tài chính bất biến trên `Order`**:
  - `staySnapshot` (tên, giá/đêm, loại, địa điểm lúc đặt)
  - `roomSubtotal`, `serviceFee`, `discountAmount`, `total`
  - `commissionRate`, `commissionAmount`, `hostNetAmount` (lưu ngay tại thời điểm tạo đơn từ `SystemConfig`, sau này sàn đổi % hoa hồng không làm sai báo cáo cũ!)
- **Cơ chế Hold TTL cho đơn `pending` chuyển khoản**:
  - Khi tạo đơn chuyển khoản, gán `expiresAt = now + pendingHoldMinutes` (30 phút).
  - Một hàm kiểm tra/dọn đơn quá hạn chạy định kỳ (hoặc lazy-expire ngay khi truy vấn lịch trống / tạo đơn / danh sách đơn): chuyển `pending` quá hạn → `expired`, giải phóng lịch phòng và hoàn lượt voucher (`released`).
  - *Ghi chú*: Đơn `COD` chờ chủ nhà duyệt trong thời hạn dài hơn (ví dụ 24h) hoặc đến trước giờ nhận phòng.
- **Chính sách hủy rõ ràng (hiển thị trước khi đặt & kiểm tra tại server)**:
  - Khách chỉ tự hủy **trước giờ nhận phòng** (`nowVietnamMinutes() < checkinAtMinutes`).
  - Sau khi đã tới/qua giờ nhận phòng, chỉ chủ nhà hoặc admin xử lý hỗ trợ.
  - Không bao giờ xóa cứng đơn hàng (`DELETE /api/orders/:id` trả `405`).

---

### Luồng 6: Đánh giá hậu lưu trú & Kiểm duyệt

- Chỉ khách có đơn `completed` tại đúng chỗ nghỉ (chưa viết review cho đơn đó) mới gửi được `POST /api/reviews`.
- Khóa `withOrderReviewLock(orderId)` chống gửi trùng 2 đánh giá song song.
- Mỗi thao tác tạo/sửa/xóa tự tính lại `Stay.rating` và `Stay.reviewCount`.
- Chủ nhà không được tự đánh giá phòng của mình; admin chỉ kiểm duyệt xóa đánh giá vi phạm (không sửa nội dung của khách).

---

### Luồng 7: Audit Log 2 lớp & Ứng cứu sự cố

- Lớp 1 (`HTTP_ACTIVITY`): gắn `X-Request-Id`, tự ghi mọi thao tác ghi/sửa/xóa, đọc nhạy cảm và lỗi `>= 400` trên `/api/*` (không nhân bản log khi admin xem `audit-logs`).
- Lớp 2 (nghiệp vụ & bảo mật): ghi vào `logs/security-audit.log` dạng JSONL append-only, tự che `[REDACTED]` mật khẩu/token/ảnh Base64.
- Sự kiện mới cần bổ sung cho các luồng thiết kế thêm:
  - `HOST_APP_SUBMITTED`, `HOST_APP_APPROVED`, `HOST_APP_REJECTED`
  - `CONFIG_UPDATED`
  - `VOUCHER_CREATED`, `VOUCHER_UPDATED`, `VOUCHER_TOGGLED`, `VOUCHER_APPLIED`, `VOUCHER_RELEASED`, `VOUCHER_REJECTED`
  - `ORDER_HOLD_EXPIRED`
  - `USER_PASSWORD_CHANGED`, `USER_ACCOUNT_ANONYMIZED`

---

## 3. Danh sách yêu cầu chức năng (Functional Requirements)

- **FR-001**: Hệ thống PHẢI lưu trữ và phục vụ cấu hình vận hành (`serviceFeePerNight`, `platformCommissionRate`, giờ mặc định, khoảng đệm, TTL giữ chỗ, danh sách tiện nghi) từ `SystemConfig` thông qua `/api/config` (công khai phần không nhạy cảm) và `PUT /api/admin/config` (chỉ `admin`).
- **FR-002**: Hệ thống PHẢI cung cấp CRUD `Voucher` cho `admin`, API kiểm tra trước `POST /api/vouchers/validate`, giữ lượt `VoucherRedemption` khi đặt phòng và hoàn lượt khi hủy/hết hạn.
- **FR-003**: Hệ thống PHẢI chặn tạo voucher giảm phần trăm `> 50%` (hoặc số tiền giảm vượt tổng tiền phòng) và không cho phép xóa cứng voucher đã có lượt dùng.
- **FR-004**: Hệ thống PHẢI lưu `serviceFee`, `commissionRate`, `commissionAmount`, `hostNetAmount` ngay trên `Order` lúc tạo đơn để đảm bảo bất biến báo cáo doanh thu.
- **FR-005**: Hệ thống PHẢI tự động hết hạn đơn chuyển khoản `pending` sau `pendingHoldMinutes` (`status: 'expired'`), giải phóng lịch phòng và trả lại lượt voucher.
- **FR-006**: Hệ thống PHẢI tải động danh sách `Loại hình` trên `SearchPage` từ `GET /api/categories`.
- **FR-007**: Hệ thống PHẢI cho phép `guest` gửi đơn đăng ký Chủ nhà (`HostApplication`) và cho phép `admin` phê duyệt/từ chối kèm lý do.
- **FR-008**: Hệ thống PHẢI cho phép người dùng đồng ý điều khoản khi đăng ký, đổi mật khẩu (tự tăng `tokenVersion`) và gửi yêu cầu ẩn danh/xóa dữ liệu cá nhân theo Luật 91/2025/QH15.
- **FR-009**: Hệ thống PHẢI giữ nguyên toàn bộ kiểm soát bảo mật và nghiệp vụ hiện có (JWT + `tokenVersion`, khóa tài khoản, chặn `admin` đặt phòng, chặn tự đặt phòng mình, kiểm tra `maxGuests`/`rooms`, `refund_pending -> refunded`, chặn xóa cứng, ẩn `ownerEmail` khi chưa đăng nhập, Rate Limit 3 mức).

---

## 4. Các thực thể dữ liệu (9 Entities)

1. `User` (đã có — thêm `consentAt`, `consentVersion`, `deletedAt`, `anonymized`)
2. `HostApplication` *(mới)*
3. `Category` (đã có)
4. `SystemConfig` *(mới)*
5. `Stay` (đã có — giữ `rating`, `reviewCount`, chuẩn hóa `place`)
6. `Voucher` *(mới)*
7. `VoucherRedemption` *(mới)*
8. `Order` (đã có — thêm `expiresAt`, `serviceFee`, `commissionRate`, `commissionAmount`, `hostNetAmount`, trạng thái `expired`)
9. `Review` (đã có)

---

## 5. Tiêu chí nghiệm thu đo lường được (Success Criteria)

- **SC-001**: 0 tham số nghiệp vụ (`CHILL10`, `50000`, `0.1`, `14:00`/`11:00`, `120` phút, dropdown `Loại hình`) còn hard-code trùng lặp giữa Frontend và Backend.
- **SC-002**: 100% kịch bản race condition (đặt trùng phòng, dùng vượt quota cuối cùng của voucher, gửi trùng review) chỉ cho phép đúng 1 request thắng (`201`), request còn lại nhận `409`.
- **SC-003**: Đơn chuyển khoản không xác nhận quá hạn tự chuyển `expired` và giải phóng cả lịch lẫn lượt voucher mà không cần thao tác tay.
- **SC-004**: Doanh thu chủ nhà và hoa hồng sàn của đơn cũ không đổi khi `admin` cập nhật tỷ lệ hoa hồng mới trong `SystemConfig`.
- **SC-005**: Mọi tài khoản `guest` mới có thể đi hết vòng đời: đăng ký → xin làm chủ nhà (hoặc đặt phòng áp voucher) → hoàn thành → đánh giá → ẩn danh dữ liệu nếu yêu cầu.
- **SC-006**: 100% bộ test tự động (`npm run test:security`) và `npm run build` đều PASS trên dữ liệu tạm cô lập.
- **SC-007**: `GET /api/stays`, `GET /api/stays/:id`, `GET /api/stays/:id/availability` khi chưa đăng nhập không trả bất kỳ trường PII nào (`guestEmail`, `ownerEmail`, `phone`, `guestName`).
- **SC-008**: File `logs/security-audit.log` ghi nhận đủ tất cả mã sự kiện mới và 0 lần rò rỉ mật khẩu/token.

---

## 6. Giả định & Phạm vi ngoài v1
- Thanh toán thật (webhook SePay/VNPay/MoMo), lưu ảnh Cloudinary/S3, xác minh email thật qua token, và MFA/2FA (TOTP/OTP) nằm ngoài phạm vi bản đồ án v1 (chỉ mô phỏng VietQR + đối soát thủ công bởi chủ nhà/admin).
- Giữ mô hình Dual-Database Adapter (MongoDB Atlas + File JSON) và khóa bộ nhớ đơn tiến trình.
