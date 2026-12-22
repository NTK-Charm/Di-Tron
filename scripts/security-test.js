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
      RATE_LIMIT_AUTH_MAX: '20',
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
      body: { name: 'Weak Short', email: 'weak1@ditron.test', password: '123456', consentAccepted: true },
    });
    assert.strictEqual(weakShort.status, 400, `Mật khẩu < 8 ký tự phải 400, nhận ${weakShort.status}`);

    const weakCommon = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { name: 'Weak Common', email: 'weak2@ditron.test', password: 'password123', consentAccepted: true },
    });
    assert.strictEqual(weakCommon.status, 400, `Mật khẩu phổ biến phải 400, nhận ${weakCommon.status}`);

    const consentMissing = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { name: 'No Consent', email: 'noconsent@ditron.test', password: 'StrongPass123!' },
    });
    assert.strictEqual(consentMissing.status, 400, 'Thiếu đồng ý chính sách phải nhận 400');
    assert.match(consentMissing.data.message, /đồng ý/i);

    const ownerTry = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { name: 'Owner Try', email: 'ownertry@ditron.test', password: 'StrongPass123!', role: 'owner', consentAccepted: true },
    });
    assert.strictEqual(ownerTry.status, 201, `Kỳ vọng 201, nhận ${ownerTry.status}: ${ownerTry.raw}`);
    assert.strictEqual(ownerTry.data.user.role, 'guest', 'Tự đăng ký role owner phải bị hạ về guest!');
    assert.ok(ownerTry.data.user.consentAt, 'Thiếu thời điểm đồng ý chính sách');
    assert.strictEqual(ownerTry.data.user.consentVersion, 'privacy-policy-v1');

    const res = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Attacker Demo',
        email: 'attacker@ditron.test',
        password: 'TestPass123!',
        role: 'admin',
        consentAccepted: true,
      },
    });
    assert.strictEqual(res.status, 201, `Kỳ vọng 201, nhận ${res.status}: ${res.raw}`);
    assert.strictEqual(res.data.user.role, 'guest', 'Role admin không bị chặn!');
    hackerUser = res.data.user;
    hackerToken = res.data.token;
    issuedTokens.push(hackerToken);
  });

  await runCase('T017. Đồng ý, đổi mật khẩu, ẩn danh và giữ nguyên đơn hàng', async () => {
    const oldEmail = 't017.account@ditron.test';
    const oldPassword = 'InitialPass123!';
    const newPassword = 'UpdatedPass456!';
    const signup = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'T017 Test User',
        email: oldEmail,
        password: oldPassword,
        consentAccepted: true,
      },
    });
    assert.strictEqual(signup.status, 201, `Đăng ký tài khoản kiểm thử thất bại: ${signup.raw}`);
    const userId = signup.data.user._id;
    const initialToken = signup.data.token;

    const samePassword = await apiFetch('/api/auth/password', {
      method: 'PUT',
      token: initialToken,
      body: { currentPassword: oldPassword, newPassword: oldPassword },
    });
    assert.strictEqual(samePassword.status, 400, 'Phải từ chối mật khẩu mới trùng mật khẩu cũ');

    const weakPassword = await apiFetch('/api/auth/password', {
      method: 'PUT',
      token: initialToken,
      body: { currentPassword: oldPassword, newPassword: 'password123' },
    });
    assert.strictEqual(weakPassword.status, 400, 'Mật khẩu mới phải qua validateNewPassword');

    const changedPassword = await apiFetch('/api/auth/password', {
      method: 'PUT',
      token: initialToken,
      body: { currentPassword: oldPassword, newPassword },
    });
    assert.strictEqual(changedPassword.status, 200, `Đổi mật khẩu thất bại: ${changedPassword.raw}`);
    assert.strictEqual((await apiFetch('/api/auth/me', { token: initialToken })).status, 401, 'Token cũ phải bị thu hồi');
    const newLogin = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { email: oldEmail, password: newPassword },
    });
    assert.strictEqual(newLogin.status, 200, `Mật khẩu mới không đăng nhập được: ${newLogin.raw}`);

    const order = await apiFetch('/api/orders', {
      method: 'POST',
      token: newLogin.data.token,
      body: {
        stayId: 'stay_02',
        guestName: 'T017 Test User',
        phone: '0900000000',
        checkin: futureDate(90),
        checkout: futureDate(92),
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(order.status, 201, `Tạo đơn kiểm thử thất bại: ${order.raw}`);
    const orderId = String(order.data.order._id);

    const lastAdmin = await apiFetch('/api/auth/account/delete', {
      method: 'POST',
      token: adminToken,
      body: { currentPassword: 'adminpassword123' },
    });
    assert.strictEqual(lastAdmin.status, 409, 'Không được ẩn danh admin cuối cùng');

    const anonymized = await apiFetch('/api/auth/account/delete', {
      method: 'POST',
      token: newLogin.data.token,
      body: { currentPassword: newPassword },
    });
    assert.strictEqual(anonymized.status, 200, `Ẩn danh tài khoản thất bại: ${anonymized.raw}`);
    assert.strictEqual((await apiFetch('/api/auth/me', { token: newLogin.data.token })).status, 401, 'Token sau ẩn danh phải bị thu hồi');
    assert.strictEqual((await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { email: `deleted_${userId}@anonymized.local`, password: newPassword },
    })).status, 401, 'Tài khoản đã ẩn danh không được đăng nhập');

    const users = await apiFetch('/api/auth/users', { token: adminToken });
    const anonymizedUser = users.data.users.find((user) => String(user._id) === String(userId));
    assert.ok(anonymizedUser, 'Không tìm thấy bản ghi User đã ẩn danh');
    assert.strictEqual(anonymizedUser.name, 'Người dùng đã xóa');
    assert.strictEqual(anonymizedUser.email, `deleted_${userId}@anonymized.local`);
    assert.strictEqual(anonymizedUser.phone, '');
    assert.strictEqual(anonymizedUser.anonymized, true);
    assert.ok(anonymizedUser.deletedAt);

    const preservedOrders = await apiFetch(`/api/orders?guestEmail=${encodeURIComponent(oldEmail)}`, { token: adminToken });
    const savedOrder = preservedOrders.data.orders.find((item) => String(item._id) === orderId);
    assert.ok(savedOrder, 'Đơn hàng phải còn nguyên sau ẩn danh');
    assert.strictEqual(savedOrder.guestEmail, oldEmail);
    assert.strictEqual(savedOrder.guestName, 'T017 Test User');
    assert.strictEqual(savedOrder.orderCode, order.data.order.orderCode);
    assert.strictEqual(savedOrder.total, order.data.order.total);

    const passwordEvents = await apiFetch('/api/admin/audit-logs?event=USER_PASSWORD_CHANGED&limit=50', { token: adminToken });
    const passwordEvent = passwordEvents.data.logs.find((entry) => entry.target?.id === String(userId));
    assert.ok(passwordEvent, 'Thiếu audit USER_PASSWORD_CHANGED');
    const passwordEventText = JSON.stringify(passwordEvent);
    assert.ok(!passwordEventText.includes(oldPassword) && !passwordEventText.includes(newPassword), 'Audit mật khẩu không được chứa mật khẩu thô');
    assert.ok(!passwordEventText.includes('$2'), 'Audit mật khẩu không được chứa password hash');

    const anonymizeEvents = await apiFetch('/api/admin/audit-logs?event=USER_ACCOUNT_ANONYMIZED&limit=50', { token: adminToken });
    const anonymizeEvent = anonymizeEvents.data.logs.find((entry) => entry.target?.id === String(userId));
    assert.ok(anonymizeEvent, 'Thiếu audit USER_ACCOUNT_ANONYMIZED');
    assert.ok(!JSON.stringify(anonymizeEvent).includes(oldEmail), 'Audit ẩn danh không được chứa email cũ');

    const activityLogs = await apiFetch('/api/admin/audit-logs?event=HTTP_ACTIVITY&limit=500', { token: adminToken });
    const deleteActivity = activityLogs.data.logs.find((entry) => entry.requestId === anonymized.headers.get('x-request-id'));
    assert.ok(deleteActivity, 'Thiếu HTTP_ACTIVITY cho yêu cầu ẩn danh');
    assert.notStrictEqual(deleteActivity.actor.email, oldEmail, 'HTTP_ACTIVITY không được giữ email cũ');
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

  // 17. Cấu hình sàn động (SystemConfig) & ảnh chụp hoa hồng bất biến
  await runCase('17. SystemConfig động & bất biến hoa hồng (netRoomRevenue)', async () => {
    const guestUpdate = await apiFetch('/api/admin/config', {
      method: 'PUT',
      token: guestToken,
      body: { serviceFeePerNight: 1000 },
    });
    assert.strictEqual(guestUpdate.status, 403, `Guest sửa config phải 403, nhận ${guestUpdate.status}`);

    const badCommission = await apiFetch('/api/admin/config', {
      method: 'PUT',
      token: adminToken,
      body: { platformCommissionRate: 0.8 },
    });
    assert.strictEqual(badCommission.status, 400, `Hoa hồng > 50% phải 400, nhận ${badCommission.status}`);

    // Đơn cũ ở mức mặc định (fee 50.000/đêm, hoa hồng 10% trên tiền phòng sau giảm giá)
    const oldOrderRes = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Config Guest',
        phone: '0912345678',
        checkin: futureDate(80),
        checkout: futureDate(82),
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(oldOrderRes.status, 201, `Tạo đơn cũ thất bại: ${oldOrderRes.raw}`);
    const oldOrder = oldOrderRes.data.order;
    // stay_01: 2 * 1,250,000 = 2,500,000; fee = 100,000; hoa hồng 10% trên 2,500,000 = 250,000; chủ nhận 2,250,000
    assert.strictEqual(oldOrder.roomSubtotal, 2500000);
    assert.strictEqual(oldOrder.serviceFee, 100000);
    assert.strictEqual(oldOrder.commissionRate, 0.1);
    assert.strictEqual(oldOrder.commissionAmount, 250000);
    assert.strictEqual(oldOrder.hostNetAmount, 2250000);

    // Đổi cấu hình lên phí 80.000/đêm và hoa hồng 25%
    const updateCfg = await apiFetch('/api/admin/config', {
      method: 'PUT',
      token: adminToken,
      body: { serviceFeePerNight: 80000, platformCommissionRate: 0.25 },
    });
    assert.strictEqual(updateCfg.status, 200, `Cập nhật config thất bại: ${updateCfg.raw}`);

    const newOrderRes = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Config Guest 2',
        phone: '0912345678',
        checkin: futureDate(85),
        checkout: futureDate(87),
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(newOrderRes.status, 201, `Tạo đơn mới thất bại: ${newOrderRes.raw}`);
    const newOrder = newOrderRes.data.order;
    assert.strictEqual(newOrder.serviceFee, 160000);
    assert.strictEqual(newOrder.total, 2660000);
    assert.strictEqual(newOrder.commissionRate, 0.25);
    assert.strictEqual(newOrder.commissionAmount, 625000);
    assert.strictEqual(newOrder.hostNetAmount, 1875000);

    // Đơn cũ phải giữ nguyên ảnh chụp hoa hồng ban đầu
    const listRes = await apiFetch('/api/orders', { token: adminToken });
    const reloadedOld = listRes.data.orders.find((o) => o._id === oldOrder._id);
    assert.strictEqual(reloadedOld.commissionRate, 0.1);
    assert.strictEqual(reloadedOld.commissionAmount, 250000);
    assert.strictEqual(reloadedOld.hostNetAmount, 2250000);

    // Khôi phục config mặc định
    const restoreCfg = await apiFetch('/api/admin/config', {
      method: 'PUT',
      token: adminToken,
      body: { serviceFeePerNight: 50000, platformCommissionRate: 0.1 },
    });
    assert.strictEqual(restoreCfg.status, 200);
  });

  // 18. Hệ thống Voucher động CRUD & validate điều kiện
  await runCase('18. Voucher động: chặn > 50%, validate điều kiện, sửa/bật/tắt & xóa', async () => {
    const validFrom = new Date(Date.now() - 86400000).toISOString();
    const validTo = new Date(Date.now() + 30 * 86400000).toISOString();

    const over50 = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: adminToken,
      body: {
        code: 'HACK60',
        title: 'Giảm 60%',
        discountType: 'percent',
        discountValue: 60,
        validFrom,
        validTo,
      },
    });
    assert.strictEqual(over50.status, 400, `Mã > 50% phải bị chặn 400, nhận ${over50.status}`);

    const createVilla = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: adminToken,
      body: {
        code: 'VILLA20',
        title: 'Giảm 20% Villa',
        discountType: 'percent',
        discountValue: 20,
        maxDiscountAmount: 600000,
        minOrderValue: 3000000,
        applicableTypes: ['Villa'],
        validFrom,
        validTo,
        usageLimitTotal: 5,
        usageLimitPerUser: 2,
      },
    });
    assert.strictEqual(createVilla.status, 201, `Tạo VILLA20 thất bại: ${createVilla.raw}`);
    const villaVoucherId = createVilla.data.voucher._id;

    // Sai loại hình (stay_01 là Homestay)
    const wrongType = await apiFetch('/api/vouchers/validate', {
      method: 'POST',
      token: guestToken,
      body: { code: 'VILLA20', items: [{ stayId: 'stay_01', nights: 3, rooms: 1 }] },
    });
    assert.strictEqual(wrongType.status, 400);

    // Chưa đủ đơn tối thiểu (stay_02 1 đêm = 2.1M < 3M)
    const underMin = await apiFetch('/api/vouchers/validate', {
      method: 'POST',
      token: guestToken,
      body: { code: 'VILLA20', items: [{ stayId: 'stay_02', nights: 1, rooms: 1 }] },
    });
    assert.strictEqual(underMin.status, 400);

    // Hợp lệ & bị chặn trần 600.000đ (stay_02 2 đêm = 4.2M * 20% = 840k -> trần 600k)
    const validRes = await apiFetch('/api/vouchers/validate', {
      method: 'POST',
      token: guestToken,
      body: { code: 'VILLA20', items: [{ stayId: 'stay_02', nights: 2, rooms: 1 }] },
    });
    assert.strictEqual(validRes.status, 200, `Validate VILLA20 thất bại: ${validRes.raw}`);
    assert.strictEqual(validRes.data.discountAmount, 600000);

    // Sửa, tắt, bật & xóa mã chưa dùng
    const updRes = await apiFetch(`/api/admin/vouchers/${villaVoucherId}`, {
      method: 'PUT',
      token: adminToken,
      body: { title: 'Giảm 20% Villa VIP' },
    });
    assert.strictEqual(updRes.status, 200);

    const toggleOff = await apiFetch(`/api/admin/vouchers/${villaVoucherId}/toggle`, {
      method: 'PATCH',
      token: adminToken,
      body: { isActive: false },
    });
    assert.strictEqual(toggleOff.status, 200);
    assert.strictEqual(toggleOff.data.voucher.isActive, false);

    const inactiveCheck = await apiFetch('/api/vouchers/validate', {
      method: 'POST',
      token: guestToken,
      body: { code: 'VILLA20', items: [{ stayId: 'stay_02', nights: 2, rooms: 1 }] },
    });
    assert.strictEqual(inactiveCheck.status, 400);

    const delUnused = await apiFetch(`/api/admin/vouchers/${villaVoucherId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.strictEqual(delUnused.status, 200);
  });

  // 19. Voucher Race Condition (quota cuối) + chặn xóa cứng + hoàn lượt khi hủy
  await runCase('19. Voucher Race Condition [201, 409], chặn xóa cứng & hoàn lượt khi hủy', async () => {
    const validFrom = new Date(Date.now() - 86400000).toISOString();
    const validTo = new Date(Date.now() + 30 * 86400000).toISOString();

    const createRace = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: adminToken,
      body: {
        code: 'RACE1',
        title: 'Suất cuối giảm 100k',
        discountType: 'fixed',
        discountValue: 100000,
        validFrom,
        validTo,
        usageLimitTotal: 1,
        usageLimitPerUser: 1,
      },
    });
    assert.strictEqual(createRace.status, 201);
    const raceVoucherId = createRace.data.voucher._id;

    const [r1, r2] = await Promise.all([
      apiFetch('/api/orders', {
        method: 'POST',
        token: guestToken,
        body: {
          stayId: 'stay_01',
          guestName: 'Race Guest',
          phone: '0912345678',
          checkin: futureDate(90),
          checkout: futureDate(92),
          voucherCode: 'RACE1',
          paymentMethod: 'Thanh toán khi nhận phòng (COD)',
        },
      }),
      apiFetch('/api/orders', {
        method: 'POST',
        token: hackerToken,
        body: {
          stayId: 'stay_02',
          guestName: 'Race Attacker',
          phone: '0912345679',
          checkin: futureDate(90),
          checkout: futureDate(92),
          voucherCode: 'RACE1',
          paymentMethod: 'Thanh toán khi nhận phòng (COD)',
        },
      }),
    ]);
    const raceStatuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepStrictEqual(raceStatuses, [201, 409], `Kỳ vọng [201, 409], nhận ${JSON.stringify(raceStatuses)}`);

    const winnerOrder = r1.status === 201 ? r1.data.order : r2.data.order;
    const winnerToken = r1.status === 201 ? guestToken : hackerToken;

    // Không được xóa cứng voucher đã có lượt dùng
    const delUsed = await apiFetch(`/api/admin/vouchers/${raceVoucherId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.strictEqual(delUsed.status, 409, `Xóa voucher đã dùng phải 409, nhận ${delUsed.status}`);

    // Hủy đơn thắng -> hoàn lượt voucher (released)
    const cancelWinner = await apiFetch(`/api/orders/${winnerOrder._id}/status`, {
      method: 'PUT',
      token: winnerToken,
      body: { status: 'cancelled' },
    });
    assert.strictEqual(cancelWinner.status, 200);
    assert.strictEqual(cancelWinner.data.order.paymentStatus, 'not_required');

    // Sau khi hoàn lượt, có thể dùng lại RACE1
    const reuseRes = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_04',
        guestName: 'Reuse Guest',
        phone: '0912345678',
        checkin: futureDate(95),
        checkout: futureDate(97),
        voucherCode: 'RACE1',
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(reuseRes.status, 201, `Dùng lại RACE1 sau hoàn lượt thất bại: ${reuseRes.raw}`);
  });

  // 20. Tự động hết hạn giữ chỗ Hold TTL (2 mức: 30p chuyển khoản & <=24h COD)
  await runCase('20. Hold TTL 2 mức: hết hạn đơn chuyển khoản, nhả phòng & hoàn lượt voucher', async () => {
    const validFrom = new Date(Date.now() - 86400000).toISOString();
    const validTo = new Date(Date.now() + 30 * 86400000).toISOString();

    const createHoldVoucher = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: adminToken,
      body: {
        code: 'HOLD10',
        title: 'Giảm 10% Hold TTL',
        discountType: 'percent',
        discountValue: 10,
        validFrom,
        validTo,
        usageLimitTotal: 1,
        usageLimitPerUser: 1,
      },
    });
    assert.strictEqual(createHoldVoucher.status, 201);

    const bankOrderRes = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_05',
        guestName: 'Hold Bank',
        phone: '0912345678',
        checkin: futureDate(100),
        checkout: futureDate(102),
        voucherCode: 'HOLD10',
        paymentMethod: 'Chuyển khoản ngân hàng',
      },
    });
    assert.strictEqual(bankOrderRes.status, 201, `Tạo đơn chuyển khoản thất bại: ${bankOrderRes.raw}`);
    const bankOrder = bankOrderRes.data.order;
    assert.strictEqual(bankOrder.status, 'pending');
    assert.strictEqual(bankOrder.paymentStatus, 'reported_pending_verification');
    assert.ok(bankOrder.expiresAt, 'Đơn chuyển khoản phải có expiresAt');
    const bankDeltaMin = (new Date(bankOrder.expiresAt).getTime() - Date.now()) / 60000;
    assert.ok(bankDeltaMin > 20 && bankDeltaMin <= 31, `TTL chuyển khoản phải ~30p, thực tế ${bankDeltaMin}`);

    const codOrderRes = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_06',
        guestName: 'Hold COD',
        phone: '0912345678',
        checkin: futureDate(105),
        checkout: futureDate(107),
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(codOrderRes.status, 201);
    assert.ok(codOrderRes.data.order.expiresAt, 'Đơn COD phải có expiresAt');
    const codDeltaHours = (new Date(codOrderRes.data.order.expiresAt).getTime() - Date.now()) / 3600000;
    assert.ok(codDeltaHours > 22 && codDeltaHours <= 24.1, `TTL COD phải <= 24h, thực tế ${codDeltaHours}`);

    // Tua ngược expiresAt của đơn chuyển khoản về quá khứ trong DB tạm
    const ordersPath = path.join(tempDataDir, 'orders.json');
    const allOrders = JSON.parse(fs.readFileSync(ordersPath, 'utf8'));
    const idx = allOrders.findIndex((o) => String(o._id) === String(bankOrder._id));
    assert.ok(idx >= 0);
    allOrders[idx].expiresAt = new Date(Date.now() - 5 * 60000).toISOString();
    fs.writeFileSync(ordersPath, JSON.stringify(allOrders, null, 2), 'utf8');

    // Gọi availability để kích hoạt lazy expiry
    const availRes = await apiFetch('/api/stays/stay_05/availability');
    assert.strictEqual(availRes.status, 200);
    assert.strictEqual(availRes.data.bookedSlots.length, 0, 'Lịch phòng phải được nhả sau khi đơn expired');

    const adminOrders = await apiFetch('/api/orders', { token: adminToken });
    const expiredOrder = adminOrders.data.orders.find((o) => o._id === bankOrder._id);
    assert.strictEqual(expiredOrder.status, 'expired');
    assert.strictEqual(expiredOrder.paymentStatus, 'not_required');
    assert.ok(expiredOrder.expiredAt);

    // Chỗ nghỉ và voucher HOLD10 đều đặt lại được
    const rebookRes = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_05',
        guestName: 'Rebook Guest',
        phone: '0912345678',
        checkin: futureDate(100),
        checkout: futureDate(102),
        voucherCode: 'HOLD10',
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(rebookRes.status, 201, `Đặt lại phòng & HOLD10 sau hết hạn thất bại: ${rebookRes.raw}`);
  });

  // 22. Regression suite cho toàn bộ lỗi phát hiện ở đợt review độc lập
  await runCase('22. Regression: validate ngày/quota/buffer, RBAC voucher, race DELETE/confirm-vs-expiry & refund expired', async () => {
    const validFrom = new Date(Date.now() - 86400000).toISOString();
    const validTo = new Date(Date.now() + 30 * 86400000).toISOString();

    // (a) Config amenitiesCatalog rỗng bị chặn
    const emptyAmenities = await apiFetch('/api/admin/config', {
      method: 'PUT',
      token: adminToken,
      body: { amenitiesCatalog: [] },
    });
    assert.strictEqual(emptyAmenities.status, 400);

    // (b) Non-admin bị chặn ở /api/admin/vouchers
    const guestAdminList = await apiFetch('/api/admin/vouchers', { token: guestToken });
    assert.strictEqual(guestAdminList.status, 403);
    const guestAdminCreate = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: guestToken,
      body: { code: 'HACKED', title: 'Hack', discountType: 'percent', discountValue: 10, validFrom, validTo },
    });
    assert.strictEqual(guestAdminCreate.status, 403);

    // (c) validFrom: null (lỗi new Date(null) -> 1970), maxDiscountAmount: 0, perUser > total
    const nullDate = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: adminToken,
      body: { code: 'NULLDATE', title: 'Null date', discountType: 'percent', discountValue: 10, validFrom: null, validTo },
    });
    assert.strictEqual(nullDate.status, 400);

    const zeroCap = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: adminToken,
      body: { code: 'ZEROCAP', title: 'Zero cap', discountType: 'percent', discountValue: 10, maxDiscountAmount: 0, validFrom, validTo },
    });
    assert.strictEqual(zeroCap.status, 400);

    const badQuota = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: adminToken,
      body: { code: 'BADQUOTA', title: 'Bad quota', discountType: 'percent', discountValue: 10, usageLimitTotal: 1, usageLimitPerUser: 5, validFrom, validTo },
    });
    assert.strictEqual(badQuota.status, 400);

    // (d) Validate chặn nights/rooms vượt biên & fixed > subtotal & malformed ID trả 404
    const hugeRooms = await apiFetch('/api/vouchers/validate', {
      method: 'POST',
      token: guestToken,
      body: { code: 'CHILL10', items: [{ stayId: 'stay_01', nights: 9999, rooms: 999 }] },
    });
    assert.strictEqual(hugeRooms.status, 400);

    const bigFixed = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: adminToken,
      body: { code: 'BIGFIX', title: 'Giảm 5 triệu', discountType: 'fixed', discountValue: 5000000, validFrom, validTo },
    });
    assert.strictEqual(bigFixed.status, 201);
    const exceedCheck = await apiFetch('/api/vouchers/validate', {
      method: 'POST',
      token: guestToken,
      body: { code: 'BIGFIX', items: [{ stayId: 'stay_01', nights: 1, rooms: 1 }] },
    });
    assert.strictEqual(exceedCheck.status, 400);

    const badPutNullDate = await apiFetch(`/api/admin/vouchers/${bigFixed.data.voucher._id}`, {
      method: 'PUT',
      token: adminToken,
      body: { validFrom: null },
    });
    assert.strictEqual(badPutNullDate.status, 400);

    const missingOrder = await apiFetch('/api/orders/nonexistent-id-12345/refund', { method: 'PUT', token: adminToken });
    assert.strictEqual(missingOrder.status, 404);

    // (e) Hoa hồng netRoomRevenue khi có voucher (không tính lên phí dịch vụ)
    const commVoucher = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: adminToken,
      body: { code: 'COMM200', title: 'Giảm 200k', discountType: 'fixed', discountValue: 200000, validFrom, validTo },
    });
    assert.strictEqual(commVoucher.status, 201);
    // stay_01: 2 * 1,250,000 = 2,500,000; -200,000 -> netRoomRevenue = 2,300,000; fee 100,000 -> total 2,400,000
    // commission 10% of 2,300,000 = 230,000; hostNet = 2,070,000
    const commOrder = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Comm Check',
        phone: '0912345678',
        checkin: futureDate(120),
        checkout: futureDate(122),
        voucherCode: 'COMM200',
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(commOrder.status, 201, `Tạo đơn COMM200 thất bại: ${commOrder.raw}`);
    assert.strictEqual(commOrder.data.order.commissionAmount, 230000);
    assert.strictEqual(commOrder.data.order.hostNetAmount, 2070000);

    // (f) cleaningBufferMinutes động: đặt đệm 240p -> đơn cách 180p bị 409
    await apiFetch('/api/admin/config', { method: 'PUT', token: adminToken, body: { cleaningBufferMinutes: 240 } });
    const tightBooking = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_01',
        guestName: 'Tight Buffer',
        phone: '0912345678',
        checkin: futureDate(122),
        checkout: futureDate(124),
        checkinTime: '14:00', // cách checkout 11:00 đúng 180 phút < 240 phút
        checkoutTime: '11:00',
        paymentMethod: 'Thanh toán khi nhận phòng (COD)',
      },
    });
    assert.strictEqual(tightBooking.status, 409, `Đệm 240p phải chặn cách 180p bằng 409, nhận ${tightBooking.status}`);
    await apiFetch('/api/admin/config', { method: 'PUT', token: adminToken, body: { cleaningBufferMinutes: 120 } });

    // (g) Race DELETE voucher vs POST /api/orders (khóa chung withVoucherLock)
    const delRaceVoucher = await apiFetch('/api/admin/vouchers', {
      method: 'POST',
      token: adminToken,
      body: { code: 'DELRACE', title: 'Race delete', discountType: 'fixed', discountValue: 50000, validFrom, validTo },
    });
    assert.strictEqual(delRaceVoucher.status, 201);
    const [delRes, bookRes] = await Promise.all([
      apiFetch(`/api/admin/vouchers/${delRaceVoucher.data.voucher._id}`, { method: 'DELETE', token: adminToken }),
      apiFetch('/api/orders', {
        method: 'POST',
        token: guestToken,
        body: {
          stayId: 'stay_03',
          guestName: 'Delete Race',
          phone: '0912345678',
          checkin: futureDate(130),
          checkout: futureDate(132),
          voucherCode: 'DELRACE',
          paymentMethod: 'Thanh toán khi nhận phòng (COD)',
        },
      }),
    ]);
    const validRacePair = (delRes.status === 200 && bookRes.status === 400)
      || (delRes.status === 409 && bookRes.status === 201);
    assert.ok(validRacePair, `Race DELETE/POST bất thường: del=${delRes.status}, book=${bookRes.status}`);

    // (h) Confirm-vs-expiry race: đơn đã hết hạn không bị ghi đè ngược về confirmed
    const raceExpOrder = await apiFetch('/api/orders', {
      method: 'POST',
      token: guestToken,
      body: {
        stayId: 'stay_06',
        guestName: 'Exp Confirm Race',
        phone: '0912345678',
        checkin: futureDate(140),
        checkout: futureDate(142),
        paymentMethod: 'Chuyển khoản ngân hàng',
      },
    });
    assert.strictEqual(raceExpOrder.status, 201);
    const ordersPath = path.join(tempDataDir, 'orders.json');
    const ordersJson = JSON.parse(fs.readFileSync(ordersPath, 'utf8'));
    const expIdx = ordersJson.findIndex((o) => String(o._id) === String(raceExpOrder.data.order._id));
    ordersJson[expIdx].expiresAt = new Date(Date.now() - 60000).toISOString();
    fs.writeFileSync(ordersPath, JSON.stringify(ordersJson, null, 2), 'utf8');

    const [confirmAttempt] = await Promise.all([
      apiFetch(`/api/orders/${raceExpOrder.data.order._id}/status`, { method: 'PUT', token: adminToken, body: { status: 'confirmed' } }),
      apiFetch('/api/stays/stay_06/availability'),
    ]);
    assert.strictEqual(confirmAttempt.status, 400, `Xác nhận đơn đã quá hạn phải bị chặn 400, nhận ${confirmAttempt.status}`);

    // (i) Đơn expired + refund_pending vẫn hoàn tiền được qua /refund
    const ordersJson2 = JSON.parse(fs.readFileSync(ordersPath, 'utf8'));
    const expIdx2 = ordersJson2.findIndex((o) => String(o._id) === String(raceExpOrder.data.order._id));
    ordersJson2[expIdx2].paymentStatus = 'refund_pending';
    fs.writeFileSync(ordersPath, JSON.stringify(ordersJson2, null, 2), 'utf8');
    const refundExpired = await apiFetch(`/api/orders/${raceExpOrder.data.order._id}/refund`, { method: 'PUT', token: adminToken });
    assert.strictEqual(refundExpired.status, 200, `Hoàn tiền đơn expired+refund_pending thất bại: ${refundExpired.raw}`);
    assert.strictEqual(refundExpired.data.order.paymentStatus, 'refunded');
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
    for (let i = 0; i < 22; i += 1) {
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

  // 21. Cách ly sanitizeInput ngoài /api & đầy đủ sự kiện Audit Log mới
  await runCase('21. Cách ly /bb-mcp khỏi sanitizeInput & đủ sự kiện Audit Log mới', async () => {
    const beforeLogs = await apiFetch('/api/admin/audit-logs?limit=500', { token: adminToken });
    const beforeSanitizeCount = beforeLogs.data.logs.filter((e) => e.event === 'INPUT_SANITIZED_SUSPICIOUS_KEYS').length;

    await apiFetch('/bb-mcp', {
      method: 'POST',
      body: {
        params: {
          _meta: { 'io.modelcontextprotocol/clientInfo': { name: 'test' } },
          capabilities: { extensions: { 'com.google.antigravity/ui': {} } },
        },
      },
    });

    const afterLogs = await apiFetch('/api/admin/audit-logs?limit=500', { token: adminToken });
    const afterSanitizeCount = afterLogs.data.logs.filter((e) => e.event === 'INPUT_SANITIZED_SUSPICIOUS_KEYS').length;
    assert.strictEqual(afterSanitizeCount, beforeSanitizeCount, 'Request ngoài /api không được sinh cảnh báo INPUT_SANITIZED_SUSPICIOUS_KEYS');

    const events = new Set(afterLogs.data.logs.map((entry) => entry.event));
    const newExpectedEvents = [
      'CONFIG_UPDATED',
      'VOUCHER_CREATED',
      'VOUCHER_UPDATED',
      'VOUCHER_TOGGLED',
      'VOUCHER_DELETED',
      'VOUCHER_DELETE_BLOCKED_USED',
      'VOUCHER_APPLIED',
      'VOUCHER_RELEASED',
      'VOUCHER_REJECTED',
      'ORDER_HOLD_EXPIRED',
    ];
    const missingNew = newExpectedEvents.filter((ev) => !events.has(ev));
    assert.strictEqual(missingNew.length, 0, `Thiếu sự kiện Audit Log mới: ${missingNew.join(', ')}`);

    // Kiểm tra không bị bypass HTTP_ACTIVITY bằng đường dẫn viết hoa /API/
    const beforeUpperLogs = await apiFetch('/api/admin/audit-logs?limit=500', { token: adminToken });
    const beforeUpperCount = beforeUpperLogs.data.logs.filter((e) => e.event === 'HTTP_ACTIVITY' && e.path === '/API/orders').length;
    await apiFetch('/API/orders', { token: adminToken });
    const afterUpperLogs = await apiFetch('/api/admin/audit-logs?limit=500', { token: adminToken });
    const afterUpperCount = afterUpperLogs.data.logs.filter((e) => e.event === 'HTTP_ACTIVITY' && e.path === '/API/orders').length;
    assert.ok(afterUpperCount > beforeUpperCount, 'Đường dẫn /API/orders phải vẫn ghi HTTP_ACTIVITY!');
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
