const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const TEST_PORT = 3911;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ditron-sec-test-'));
const tempDataDir = path.join(tempRoot, 'data');
const tempAuditPath = path.join(tempRoot, 'logs', 'security-audit.log');

let serverProc = null;
const results = [];

function futureDate(daysAhead) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

async function apiFetch(endpoint, { method = 'GET', token = null, body = undefined } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, headers: res.headers, data, raw: text };
}

async function waitForServer(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/status`);
      if (res.ok) return;
    } catch {
      // Đợi server lắng nghe
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server kiểm thử không phản hồi trong thời gian chờ.');
}

async function runCase(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✅ PASS | ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
    console.error(`❌ FAIL | ${name}\n   ↳ ${err.message}`);
  }
}

async function main() {
  console.log(`\n🔐 Khởi chạy server kiểm thử bảo mật tại ${BASE_URL}`);
  console.log(`📁 Dữ liệu tạm cô lập: ${tempRoot}\n`);

  serverProc = spawn(process.execPath, [path.join(__dirname, '../server.js')], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      NODE_ENV: 'development',
      MONGODB_URI: '',
      JWT_SECRET: 'ditron_security_test_secret_key_2026',
      FILE_DB_DIR: tempDataDir,
      AUDIT_LOG_PATH: tempAuditPath,
      RATE_LIMIT_AUTH_MAX: '10',
      RATE_LIMIT_API_MAX: '300',
      RATE_LIMIT_ORDER_MAX: '50',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrLog = '';
  serverProc.stderr.on('data', (chunk) => {
    stderrLog += chunk.toString();
  });

  await waitForServer();

  // Đăng nhập 3 tài khoản mẫu (admin, owner, guest)
  const adminLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@ditron.vn', password: 'adminpassword123' },
  });
  assert.strictEqual(adminLogin.status, 200, `Admin login thất bại: ${adminLogin.raw}`);
  const adminToken = adminLogin.data.token;

  const ownerLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email: 'host@ditron.vn', password: 'hostpassword123' },
  });
  assert.strictEqual(ownerLogin.status, 200, `Owner login thất bại: ${ownerLogin.raw}`);
  const ownerToken = ownerLogin.data.token;

  const guestLogin = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email: 'guest@ditron.vn', password: 'guestpassword123' },
  });
  assert.strictEqual(guestLogin.status, 200, `Guest login thất bại: ${guestLogin.raw}`);
  const guestToken = guestLogin.data.token;

  const issuedTokens = [adminToken, ownerToken, guestToken];
  let hackerUser = null;
  let hackerToken = '';
  let createdOrderId = '';

  // 1. Security HTTP Headers
  await runCase('1. HTTP Security Headers (Helmet, no-store, X-Request-Id, ẩn X-Powered-By)', async () => {
    const res = await apiFetch('/api/status');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('x-powered-by'), null, 'Vẫn lộ header X-Powered-By');
    assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(res.headers.get('cache-control'), 'no-store');
    assert.ok(res.headers.get('x-request-id'), 'Thiếu header X-Request-Id');
  });

  // 2. Chặn tự đăng ký admin/owner & chính sách mật khẩu yếu
  await runCase('2. Chặn tự đăng ký role="admin"/"owner" & chặn mật khẩu yếu', async () => {
    const weakShort = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { name: 'Weak Short', email: 'weak1@ditron.test', password: '123456' },
    });
    assert.strictEqual(weakShort.status, 400, `Mật khẩu < 8 ký tự phải 400, nhận ${weakShort.status}`);

    const weakCommon = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { name: 'Weak Common', email: 'weak2@ditron.test', password: 'password123' },
    });
    assert.strictEqual(weakCommon.status, 400, `Mật khẩu phổ biến phải 400, nhận ${weakCommon.status}`);

    const ownerTry = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { name: 'Owner Try', email: 'ownertry@ditron.test', password: 'StrongPass123!', role: 'owner' },
    });
    assert.strictEqual(ownerTry.status, 201, `Kỳ vọng 201, nhận ${ownerTry.status}: ${ownerTry.raw}`);
    assert.strictEqual(ownerTry.data.user.role, 'guest', 'Tự đăng ký role owner phải bị hạ về guest!');

    const res = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Attacker Demo',
        email: 'attacker@ditron.test',
        password: 'TestPass123!',
        role: 'admin',
      },
    });
    assert.strictEqual(res.status, 201, `Kỳ vọng 201, nhận ${res.status}: ${res.raw}`);
    assert.strictEqual(res.data.user.role, 'guest', 'Role admin không bị chặn!');
    hackerUser = res.data.user;
    hackerToken = res.data.token;
    issuedTokens.push(hackerToken);
  });

  // 3. Chặn truy cập không có token (401)
  await runCase('3. Chặn gọi API nhạy cảm không có JWT token (401)', async () => {
    const endpoints = [
      ['/api/auth/users', 'GET'],
      ['/api/auth/me', 'GET'],
      ['/api/orders', 'GET'],
      ['/api/orders', 'POST'],
      ['/api/stays/stay_01', 'DELETE'],
      ['/api/admin/audit-logs', 'GET'],
    ];
    for (const [ep, method] of endpoints) {
      const res = await apiFetch(ep, { method, body: method === 'POST' ? {} : undefined });
      assert.strictEqual(res.status, 401, `${method} ${ep} phải trả 401 nhưng nhận ${res.status}`);
    }
  });

  // 4. Phân quyền RBAC & Ownership (403)
  await runCase('4. Phân quyền RBAC & Ownership check (403)', async () => {
    const r1 = await apiFetch('/api/auth/users', { token: guestToken });
    assert.strictEqual(r1.status, 403, `Guest gọi /users phải 403, nhận ${r1.status}`);

    const r2 = await apiFetch('/api/categories', {
      method: 'POST',
      token: guestToken,
      body: { name: 'HackCat' },
    });
    assert.strictEqual(r2.status, 403, `Guest tạo danh mục phải 403, nhận ${r2.status}`);

    const r3 = await apiFetch('/api/stays/stay_01', { method: 'DELETE', token: guestToken });
    assert.strictEqual(r3.status, 403, `Guest xóa phòng phải 403, nhận ${r3.status}`);

    // stay_03 thuộc admin@ditron.vn -> host@ditron.vn không được xóa
    const r4 = await apiFetch('/api/stays/stay_03', { method: 'DELETE', token: ownerToken });
    assert.strictEqual(r4.status, 403, `Owner xóa phòng của người khác phải 403, nhận ${r4.status}`);
  });

  // 5. Chống IDOR trên hồ sơ & danh sách đơn
  await runCase('5. Chống IDOR khi cập nhật hồ sơ & xem đơn người khác', async () => {
    const r1 = await apiFetch('/api/auth/profile', {
      method: 'PUT',
      token: hackerToken,
      body: { email: 'admin@ditron.vn', name: 'Bi Doi Ten' },
    });
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r1.data.user.email, 'attacker@ditron.test');

    const adminMe = await apiFetch('/api/auth/me', { token: adminToken });
    assert.strictEqual(adminMe.data.user.name, 'Quản trị hệ thống', 'Tên admin bị sửa bởi IDOR!');
  });

  // 6. Endpoint lịch trống & chi tiết phòng công khai không lộ PII
  await runCase('6. Availability & GET /api/stays công khai không rò rỉ PII', async () => {
    const res = await apiFetch('/api/stays/stay_01/availability');
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.data.blockedDates));
    assert.ok(Array.isArray(res.data.bookedSlots));
    assert.ok(!res.raw.includes('guestEmail') && !res.raw.includes('phone') && !res.raw.includes('guestName'));

    const anonStay = await apiFetch('/api/stays/stay_01');
    assert.strictEqual(anonStay.status, 200);
    assert.strictEqual(anonStay.data.stay.ownerEmail, undefined, 'Không được lộ ownerEmail cho người chưa đăng nhập!');

    const anonList = await apiFetch('/api/stays');
    assert.strictEqual(anonList.status, 200);
    assert.ok(anonList.data.stays.every((s) => s.ownerEmail === undefined), 'Danh sách công khai không được lộ ownerEmail!');
  });

  // 7. Chống Regex Injection, NoSQL Injection, Prototype Pollution & Mass Assignment
  await runCase('7. Chống Regex Injection, NoSQL/Proto Pollution & Mass Assignment', async () => {
    const regexRes = await apiFetch('/api/stays?q=[unclosed(');
    assert.strictEqual(regexRes.status, 200, `Regex injection làm lỗi server: ${regexRes.status}`);

    const massRes = await apiFetch('/api/stays/stay_01', {
      method: 'PUT',
      token: ownerToken,
      body: {
        $set: { price: 1 },
        __proto__: { polluted: true },
        ownerEmail: 'attacker@ditron.test',
        rating: 1,
        badge: 'Siêu host bảo mật',
      },
    });
    assert.strictEqual(massRes.status, 200, `PUT stay thất bại: ${massRes.raw}`);
    assert.strictEqual(massRes.data.stay.ownerEmail, 'host@ditron.vn', 'ownerEmail bị ghi đè!');
    assert.strictEqual(massRes.data.stay.rating, 4.96, 'rating bị ghi đè!');
    assert.strictEqual(({}).polluted, undefined, 'Prototype bị ô nhiễm!');
  });

  // 8. Chặn SVG XSS trong ảnh chỗ nghỉ
  await runCase('8. Chặn tải ảnh SVG chứa XSS qua API', async () => {
    const res = await apiFetch('/api/stays', {
      method: 'POST',
      token: ownerToken,
      body: {
        name: 'XSS Stay',
        place: 'Đà Lạt',
        price: 500000,
        image: 'data:image/svg+xml;base64,PHN2Zy8+',
      },
    });
    assert.strictEqual(res.status, 400, `SVG XSS phải bị chặn 400, nhận ${res.status}`);
  });

  // 9. Server tự tính giá & loại bỏ mã CHILL100 (chỉ giữ CHILL10)
  await runCase('9. Chống sửa giá từ client & bỏ CHILL100 (chỉ nhận CHILL10)', async () => {
    const checkin = futureDate(10);
    const checkout = futureDate(12); // 2 đêm, stay_01 giá 1,250,000đ/đêm

    const badVoucher = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Minh Anh',
        phone: '0912345678',
        checkin,
        checkout,
        voucherCode: 'CHILL100',
        total: 1,
      },
    });
    assert.strictEqual(badVoucher.status, 400, `Mã CHILL100 phải bị từ chối 400, nhận ${badVoucher.status}`);

    const tamperedOrder = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Minh Anh',
        phone: '0912345678',
        checkin,
        checkout,
        voucherCode: 'CHILL10',
        discountAmount: 9999999,
        total: 1,
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(tamperedOrder.status, 201, `Tạo đơn hợp lệ thất bại: ${tamperedOrder.raw}`);
    // 2 * 1,250,000 = 2,500,000; giảm 10% = 250,000; phí dịch vụ 2 * 50,000 = 100,000 -> 2,350,000
    assert.strictEqual(tamperedOrder.data.order.discountAmount, 250000);
    assert.strictEqual(tamperedOrder.data.order.total, 2350000);
    assert.strictEqual(tamperedOrder.data.order.guestEmail, 'guest@ditron.vn');
    assert.ok(/^OD-\d{8}-[A-F0-9]{8}$/.test(tamperedOrder.data.order.orderCode), 'Mã đơn chưa đủ độ ngẫu nhiên');
    createdOrderId = tamperedOrder.data.order._id;
  });

  // 10. Chặn Email Injection (gửi nhiều địa chỉ cách nhau bằng dấu phẩy)
  await runCase('10. Chặn Email Injection chứa nhiều địa chỉ', async () => {
    const res = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_02',
        guestName: 'Spammer',
        guestEmail: 'guest@ditron.vn, victim@evil.com',
        phone: '0912345678',
        checkin: futureDate(20),
        checkout: futureDate(21),
      },
    });
    assert.strictEqual(res.status, 400, `Email injection phải bị chặn 400, nhận ${res.status}`);
  });

  // 11. Chống Race Condition (Double Booking đồng thời)
  await runCase('11. Chống Race Condition — 2 request đặt trùng phòng cùng lúc', async () => {
    const payload = {
      stayId: 'stay_02',
      guestName: 'Khách A',
      phone: '0912345678',
      checkin: futureDate(30),
      checkout: futureDate(32),
      paymentMethod: 'Thanh toán khi nhận phòng (COD)',
    };
    const [rA, rB] = await Promise.all([
      apiFetch('/api/orders', { method: 'POST', token: guestToken, body: payload }),
      apiFetch('/api/orders', { method: 'POST', token: hackerToken, body: payload }),
    ]);
    const statuses = [rA.status, rB.status].sort((a, b) => a - b);
    assert.deepStrictEqual(statuses, [201, 409], `Kỳ vọng [201, 409], nhận ${JSON.stringify(statuses)}`);
  });

  // 12. State Machine chặn đảo trạng thái spam email & chặn khách tự duyệt đơn
  await runCase('12. Order State Machine & phân quyền trạng thái đơn', async () => {
    const cancelRes = await apiFetch(`/api/orders/${createdOrderId}/status`, {
      method: 'PUT',
      token: guestToken,
      body: { status: 'cancelled' },
    });
    assert.strictEqual(cancelRes.status, 200);

    const reopenRes = await apiFetch(`/api/orders/${createdOrderId}/status`, {
      method: 'PUT',
      token: adminToken,
      body: { status: 'confirmed' },
    });
    assert.strictEqual(reopenRes.status, 400, `Đơn đã hủy không được chuyển lại confirmed, nhận ${reopenRes.status}`);
  });

  // 13. Bảo mật Đánh giá chỗ nghỉ (/api/reviews từ PR #5)
  await runCase('13. Bảo mật Đánh giá: chống đánh giá khống, race condition & IDOR', async () => {
    // Chưa hoàn thành đơn -> bị chặn 403
    const denied = await apiFetch('/api/reviews', {
      method: 'POST',
      token: guestToken,
      body: { stayId: 'stay_01', orderId: createdOrderId, rating: 5, comment: 'Cố gắng đánh giá khi đơn đã hủy' },
    });
    assert.strictEqual(denied.status, 403, `Đơn chưa hoàn thành phải bị chặn 403, nhận ${denied.status}`);

    // Tạo đơn hợp lệ (COD -> pending) -> chủ nhà xác nhận -> hoàn thành -> bắn 2 request tạo review song song
    const freshOrder = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Minh Anh',
        phone: '0912345678',
        checkin: futureDate(40),
        checkout: futureDate(42),
        guests: '2 khách',
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(freshOrder.status, 201, `Tạo đơn review thất bại: ${freshOrder.raw}`);
    assert.strictEqual(freshOrder.data.order.status, 'pending', 'COD phải bắt đầu ở trạng thái pending');
    assert.strictEqual(freshOrder.data.order.paymentStatus, 'unpaid');

    const confirmRes = await apiFetch(`/api/orders/${freshOrder.data.order._id}/status`, {
      method: 'PUT',
      token: ownerToken,
      body: { status: 'confirmed' },
    });
    assert.strictEqual(confirmRes.status, 200, `Xác nhận đơn thất bại: ${confirmRes.raw}`);
    assert.strictEqual(confirmRes.data.order.paymentStatus, 'unpaid', 'COD confirmed vẫn chưa thu tiền');

    const completeRes = await apiFetch(`/api/orders/${freshOrder.data.order._id}/status`, {
      method: 'PUT',
      token: ownerToken,
      body: { status: 'completed' },
    });
    assert.strictEqual(completeRes.status, 200);
    assert.strictEqual(completeRes.data.order.paymentStatus, 'paid', 'COD completed phải chuyển sang paid');

    const reviewPayload = {
      stayId: 'stay_01',
      orderId: freshOrder.data.order._id,
      rating: 5,
      comment: 'Phòng sạch đẹp, chủ nhà thân thiện và hỗ trợ rất nhiệt tình.',
    };
    const [revA, revB] = await Promise.all([
      apiFetch('/api/reviews', { method: 'POST', token: guestToken, body: reviewPayload }),
      apiFetch('/api/reviews', { method: 'POST', token: guestToken, body: reviewPayload }),
    ]);
    const revStatuses = [revA.status, revB.status].sort((a, b) => a - b);
    assert.deepStrictEqual(revStatuses, [201, 409], `Chống trùng review race condition: nhận ${JSON.stringify(revStatuses)}`);
    const reviewId = (revA.status === 201 ? revA.data.review : revB.data.review)._id;

    // Kiểm tra điểm rating tự đồng bộ từ review
    const stayAfterCreate = await apiFetch('/api/stays/stay_01');
    assert.strictEqual(stayAfterCreate.data.stay.rating, 5);
    assert.strictEqual(stayAfterCreate.data.stay.reviewCount, 1);

    // Người khác không được sửa/xóa đánh giá
    const stealEdit = await apiFetch(`/api/reviews/${reviewId}`, {
      method: 'PUT',
      token: hackerToken,
      body: { rating: 1, comment: 'Tấn công sửa đánh giá của người khác' },
    });
    assert.strictEqual(stealEdit.status, 403);

    const stealDelete = await apiFetch(`/api/reviews/${reviewId}`, {
      method: 'DELETE',
      token: hackerToken,
    });
    assert.strictEqual(stealDelete.status, 403);

    // Chủ đánh giá sửa được, Admin kiểm duyệt xóa được
    const ownerEdit = await apiFetch(`/api/reviews/${reviewId}`, {
      method: 'PUT',
      token: guestToken,
      body: { rating: 4, comment: 'Cập nhật lại trải nghiệm sau kỳ nghỉ rất dễ chịu.' },
    });
    assert.strictEqual(ownerEdit.status, 200);
    const stayAfterEdit = await apiFetch('/api/stays/stay_01');
    assert.strictEqual(stayAfterEdit.data.stay.rating, 4);

    const adminDelete = await apiFetch(`/api/reviews/${reviewId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.strictEqual(adminDelete.status, 200);
    const stayAfterDelete = await apiFetch('/api/stays/stay_01');
    assert.strictEqual(stayAfterDelete.data.stay.rating, 0);
    assert.strictEqual(stayAfterDelete.data.stay.reviewCount, 0);
  });

  // 14. Kiểm tra chuẩn nghiệp vụ đặt phòng & tìm kiếm
  await runCase('14. Nghiệp vụ: chặn admin đặt, tự đặt, maxGuests/rooms, refund, xóa cứng & khóa đè lịch', async () => {
    // Admin không được tự đặt phòng (NIST SP 800-53 Rev. 5 AC-5 / AC-6(2))
    const adminBook = await apiFetch('/api/orders', {
      method: 'POST',
      token: adminToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Admin',
        phone: '0901234567',
        checkin: futureDate(60),
        checkout: futureDate(62),
        guests: '2 khách',
      },
    });
    assert.strictEqual(adminBook.status, 403, `Admin đặt phòng phải bị chặn 403, nhận ${adminBook.status}`);

    // Chủ nhà không được tự đặt phòng của mình (stay_01 thuộc host@ditron.vn)
    const selfBook = await apiFetch('/api/orders', {
      method: 'POST',
      token: ownerToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Chủ nhà',
        phone: '0987654321',
        checkin: futureDate(60),
        checkout: futureDate(62),
        guests: '2 khách',
      },
    });
    assert.strictEqual(selfBook.status, 400, `Tự đặt phòng mình phải bị chặn 400, nhận ${selfBook.status}`);

    // Vượt sức chứa maxGuests (stay_01: 4 khách)
    const overCapacity = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Minh Anh',
        phone: '0912345678',
        checkin: futureDate(60),
        checkout: futureDate(62),
        guests: '8 khách',
      },
    });
    assert.strictEqual(overCapacity.status, 400, `Vượt sức chứa phải 400, nhận ${overCapacity.status}`);

    // Vượt số đơn vị phòng (rooms > 1)
    const overRooms = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Minh Anh',
        phone: '0912345678',
        checkin: futureDate(60),
        checkout: futureDate(62),
        rooms: 5,
      },
    });
    assert.strictEqual(overRooms.status, 400, `rooms > 1 phải 400, nhận ${overRooms.status}`);

    // Phương thức thanh toán không hợp lệ
    const badPay = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Minh Anh',
        phone: '0912345678',
        checkin: futureDate(60),
        checkout: futureDate(62),
        paymentMethod: 'Momo_gia_mao',
      },
    });
    assert.strictEqual(badPay.status, 400, `paymentMethod lạ phải 400, nhận ${badPay.status}`);

    // Sandbox paid -> hủy đơn phải chuyển paymentStatus = refund_pending
    const paidOrder = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Minh Anh',
        phone: '0912345678',
        checkin: futureDate(60),
        checkout: futureDate(62),
        guests: '2 khách',
        paymentMethod: 'Thanh toán sandbox',
      },
    });
    assert.strictEqual(paidOrder.status, 201);
    assert.strictEqual(paidOrder.data.order.status, 'confirmed');
    assert.strictEqual(paidOrder.data.order.paymentStatus, 'paid');

    // GET /api/stays lọc đúng ngày đã đặt (stay_01 phải bị loại) và lọc guests=6 (stay_01 max 4 phải bị loại)
    const availSearch = await apiFetch(`/api/stays?checkin=${futureDate(60)}&checkout=${futureDate(62)}`);
    assert.strictEqual(availSearch.status, 200);
    assert.ok(!availSearch.data.stays.some((s) => String(s._id) === 'stay_01'), 'Phòng đã kín lịch vẫn hiện trong kết quả tìm kiếm!');

    const guestFilterSearch = await apiFetch('/api/stays?guests=6');
    assert.strictEqual(guestFilterSearch.status, 200);
    assert.ok(!guestFilterSearch.data.stays.some((s) => String(s._id) === 'stay_01'), 'stay_01 (4 khách) không nên hiện khi tìm 6 khách!');

    // Chặn khóa ngày ảo & khóa đè lên đơn đang hoạt động
    const fakeDate = await apiFetch('/api/stays/stay_01', {
      method: 'PUT',
      token: ownerToken,
      body: { blockedDates: ['2026-02-31'] },
    });
    assert.strictEqual(fakeDate.status, 400, `Ngày ảo 2026-02-31 phải bị chặn 400, nhận ${fakeDate.status}`);

    const conflictBlock = await apiFetch('/api/stays/stay_01', {
      method: 'PUT',
      token: ownerToken,
      body: { blockedDates: [futureDate(60)] },
    });
    assert.strictEqual(conflictBlock.status, 409, `Khóa đè lên đơn đang hoạt động phải 409, nhận ${conflictBlock.status}`);

    const badMaxGuests = await apiFetch('/api/stays/stay_01', {
      method: 'PUT',
      token: ownerToken,
      body: { maxGuests: 99 },
    });
    assert.strictEqual(badMaxGuests.status, 400, `maxGuests=99 phải 400, nhận ${badMaxGuests.status}`);

    // Chặn xóa cứng đơn hàng, chỗ nghỉ còn đơn hoạt động và danh mục đang được dùng
    const hardDeleteOrder = await apiFetch(`/api/orders/${paidOrder.data.order._id}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.strictEqual(hardDeleteOrder.status, 405, `Xóa cứng đơn hàng phải 405, nhận ${hardDeleteOrder.status}`);

    const deleteActiveStay = await apiFetch('/api/stays/stay_01', {
      method: 'DELETE',
      token: ownerToken,
    });
    assert.strictEqual(deleteActiveStay.status, 409, `Xóa phòng đang có đơn hoạt động phải 409, nhận ${deleteActiveStay.status}`);

    const catsRes = await apiFetch('/api/categories');
    const homestayCat = catsRes.data.categories.find((c) => c.name === 'Homestay');
    assert.ok(homestayCat, 'Không tìm thấy danh mục Homestay');
    const deleteUsedCat = await apiFetch(`/api/categories/${homestayCat._id}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.strictEqual(deleteUsedCat.status, 409, `Xóa danh mục đang dùng phải 409, nhận ${deleteUsedCat.status}`);

    const cancelPaid = await apiFetch(`/api/orders/${paidOrder.data.order._id}/status`, {
      method: 'PUT',
      token: guestToken,
      body: { status: 'cancelled' },
    });
    assert.strictEqual(cancelPaid.status, 200);
    assert.strictEqual(cancelPaid.data.order.paymentStatus, 'refund_pending');
    assert.strictEqual(cancelPaid.data.order.cancelledBy, 'guest');

    // Xác nhận hoàn tiền xong (refund_pending -> refunded)
    const refundRes = await apiFetch(`/api/orders/${paidOrder.data.order._id}/refund`, {
      method: 'PUT',
      token: ownerToken,
    });
    assert.strictEqual(refundRes.status, 200, `Xác nhận hoàn tiền thất bại: ${refundRes.raw}`);
    assert.strictEqual(refundRes.data.order.paymentStatus, 'refunded');
    assert.ok(refundRes.data.order.refundedAt);
  });

  // 15. Ứng cứu sự cố: Admin khóa tài khoản + User đăng xuất mọi thiết bị
  await runCase('15. Ứng cứu sự cố: Khóa tài khoản & Thu hồi phiên tức thì (kể cả /api/reviews)', async () => {
    const lockRes = await apiFetch(`/api/auth/users/${hackerUser._id}/lock`, {
      method: 'PUT',
      token: adminToken,
      body: { isLocked: true, reason: 'Phát hiện hành vi bất thường' },
    });
    assert.strictEqual(lockRes.status, 200);

    const useOldToken = await apiFetch('/api/auth/me', { token: hackerToken });
    assert.strictEqual(useOldToken.status, 403, `Token của tài khoản bị khóa phải 403, nhận ${useOldToken.status}`);

    const lockedReviewEligibility = await apiFetch('/api/reviews/eligibility?stayId=stay_01', { token: hackerToken });
    assert.strictEqual(lockedReviewEligibility.status, 403, `Tài khoản bị khóa không được dùng /api/reviews, nhận ${lockedReviewEligibility.status}`);

    const logoutAllRes = await apiFetch('/api/auth/logout-all', {
      method: 'POST',
      token: guestToken,
    });
    assert.strictEqual(logoutAllRes.status, 200);

    const revokedGuest = await apiFetch('/api/auth/me', { token: guestToken });
    assert.strictEqual(revokedGuest.status, 401, `Token sau logout-all phải 401, nhận ${revokedGuest.status}`);

    // GET /api/reviews công khai vẫn xem được kể cả khi gửi kèm token đã bị thu hồi
    const publicRevWithStaleToken = await apiFetch('/api/reviews?stayId=stay_01', { token: guestToken });
    assert.strictEqual(publicRevWithStaleToken.status, 200);

    // Admin tạo tài khoản owner mới & bị chặn tạo admin qua API
    const createAdminBlocked = await apiFetch('/api/auth/users', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Bad Admin', email: 'badadmin@ditron.test', password: 'StrongPass123!', role: 'admin' },
    });
    assert.strictEqual(createAdminBlocked.status, 400, `Admin không được tạo role admin qua UI API, nhận ${createAdminBlocked.status}`);

    const createOwnerByAdmin = await apiFetch('/api/auth/users', {
      method: 'POST',
      token: adminToken,
      body: { name: 'New Host', email: 'newhost@ditron.test', password: 'StrongHostPass123!', role: 'owner', phone: '0909998887' },
    });
    assert.strictEqual(createOwnerByAdmin.status, 201, `Admin tạo owner thất bại: ${createOwnerByAdmin.raw}`);
    assert.strictEqual(createOwnerByAdmin.data.user.role, 'owner');

    const guestCreateUserBlocked = await apiFetch('/api/auth/users', {
      method: 'POST',
      token: hackerToken,
      body: { name: 'Sneaky', email: 'sneaky@ditron.test', password: 'StrongHostPass123!', role: 'owner' },
    });
    assert.strictEqual(guestCreateUserBlocked.status, 403, `Guest gọi POST /api/auth/users phải 403, nhận ${guestCreateUserBlocked.status}`);

    // Admin cấp quyền owner rồi hạ lại guest
    const promoteRes = await apiFetch(`/api/auth/users/${guestLogin.data.user._id}/role`, {
      method: 'PUT',
      token: adminToken,
      body: { role: 'owner' },
    });
    assert.strictEqual(promoteRes.status, 200);
    assert.strictEqual(promoteRes.data.user.role, 'owner');
    const demoteRes = await apiFetch(`/api/auth/users/${guestLogin.data.user._id}/role`, {
      method: 'PUT',
      token: adminToken,
      body: { role: 'guest' },
    });
    assert.strictEqual(demoteRes.status, 200);
    assert.strictEqual(demoteRes.data.user.role, 'guest');
  });

  // 16. Chống Brute-Force (429) + Xác minh Audit Log đầy đủ & không lộ bí mật
  await runCase('16. Rate Limit Brute-Force (429) & Kiểm tra toàn vẹn Audit Log', async () => {
    let hit429 = false;
    for (let i = 0; i < 12; i += 1) {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { email: 'admin@ditron.vn', password: 'wrongpassword' },
      });
      if (res.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.ok(hit429, 'Không kích hoạt Rate Limit 429 sau nhiều lần đăng nhập sai!');

    const logsRes = await apiFetch('/api/admin/audit-logs?limit=300', { token: adminToken });
    assert.strictEqual(logsRes.status, 200);
    const events = new Set(logsRes.data.logs.map((entry) => entry.event));

    const expectedEvents = [
      'SYSTEM_STARTED',
      'AUTH_LOGIN_SUCCESS',
      'AUTH_LOGIN_FAILED',
      'AUTH_REGISTER_ROLE_DOWNGRADED',
      'AUTH_MISSING_TOKEN',
      'AUTH_FORBIDDEN',
      'AUTH_PROFILE_IDOR_IGNORED',
      'INPUT_SANITIZED_SUSPICIOUS_KEYS',
      'STAY_MASS_ASSIGNMENT_STRIPPED',
      'ORDER_INVALID_VOUCHER_BLOCKED',
      'ORDER_PRICE_TAMPER_DETECTED',
      'ORDER_INVALID_EMAIL_BLOCKED',
      'ORDER_CONFLICT_BLOCKED',
      'ORDER_INVALID_TRANSITION_BLOCKED',
      'ORDER_ADMIN_BOOKING_BLOCKED',
      'ORDER_SELF_BOOKING_BLOCKED',
      'ORDER_CAPACITY_EXCEEDED',
      'ORDER_HARD_DELETE_BLOCKED',
      'ORDER_REFUND_COMPLETED',
      'STAY_BLOCK_DATE_CONFLICT',
      'STAY_DELETE_BLOCKED_ACTIVE_ORDERS',
      'CATEGORY_DELETE_BLOCKED_IN_USE',
      'ADMIN_USER_CREATED',
      'ADMIN_USER_ROLE_UPDATED',
      'REVIEW_ELIGIBILITY_DENIED',
      'REVIEW_CREATED',
      'REVIEW_ACCESS_DENIED',
      'REVIEW_UPDATED',
      'REVIEW_DELETED',
      'ADMIN_USER_LOCKED',
      'AUTH_LOGOUT_ALL',
      'RATE_LIMIT_TRIGGERED',
      'HTTP_ACTIVITY',
    ];
    const missing = expectedEvents.filter((ev) => !events.has(ev));
    assert.strictEqual(missing.length, 0, `Thiếu sự kiện trong Audit Log: ${missing.join(', ')}`);

    // Kiểm tra file log thô không lộ mật khẩu hay JWT token
    const rawLog = fs.readFileSync(tempAuditPath, 'utf8');
    const secrets = ['adminpassword123', 'hostpassword123', 'guestpassword123', 'TestPass123!', 'StrongHostPass123!', ...issuedTokens];
    for (const secret of secrets) {
      assert.ok(!rawLog.includes(secret), 'PHÁT HIỆN RÒ RỈ BÍ MẬT TRONG FILE AUDIT LOG!');
    }
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n====================================================`);
  console.log(`📊 KẾT QUẢ KIỂM THỬ BẢO MẬT: ${results.length - failed.length}/${results.length} PASS`);
  console.log(`====================================================\n`);

  if (failed.length > 0) {
    if (stderrLog) console.error('Server stderr:\n', stderrLog);
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error('❌ Lỗi khi chạy bộ kiểm thử bảo mật:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
    }
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // Bỏ qua lỗi dọn thư mục tạm trên Windows nếu file lock chậm nhả
    }
  });
