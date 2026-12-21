const nodemailer = require('nodemailer');
const { isValidSingleEmail } = require('../middleware/security');
const { logSecurityEvent } = require('./auditLogger');

let cachedTransporter = null;
let cachedAuthKey = '';

const PAYMENT_STATUS_LABELS = {
  unpaid: 'Chưa thanh toán',
  reported_pending_verification: 'Chờ đối soát',
  paid: 'Đã thanh toán',
  refund_pending: 'Chờ hoàn tiền',
  refunded: 'Đã hoàn tiền',
  not_required: 'Không yêu cầu thanh toán trước',
};

const escapeHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatCurrency = (amount) =>
  `${new Intl.NumberFormat('vi-VN').format(Number(amount) || 0)} đ`;

const formatDateTimeVN = (value) => {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? date.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
    : '';
};

const getTransporter = () => {
  const user = (process.env.MAIL_USER || '').trim();
  const pass = (process.env.MAIL_PASS || '').replace(/\s+/g, '');
  if (!user || !pass) return null;

  const authKey = `${user}:${pass}`;
  if (!cachedTransporter || cachedAuthKey !== authKey) {
    cachedTransporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass },
    });
    cachedAuthKey = authKey;
  }

  return { transporter: cachedTransporter, user };
};

const buildEmailContent = (order, eventType, defaults = {}) => {
  const code = order.orderCode || String(order._id || '');
  const guestName = order.guestName || 'Quý khách';
  const stayName = order.stayName || 'Chỗ nghỉ Đi Trốn';
  const place = order.staySnapshot?.place || '';
  const checkin = order.checkin || order.arrival || '';
  const checkout = order.checkout || order.departure || '';
  const checkinTime = order.checkinTime || defaults.defaultCheckinTime || '14:00';
  const checkoutTime = order.checkoutTime || defaults.defaultCheckoutTime || '11:00';
  const nights = Number(order.nights) || 1;
  const rooms = Number(order.rooms) || 1;
  const guests = order.guests || '2 khách';
  const paymentMethod = order.paymentMethod || 'Chưa cập nhật';
  const paymentStatusLabel = PAYMENT_STATUS_LABELS[order.paymentStatus] || '';
  const totalFormatted = formatCurrency(order.total);
  const voucherCode = order.voucherCode || '';
  const discountAmount = Number(order.discountAmount) || 0;
  const note = order.note || '';
  const ownerEmail = order.ownerEmail || '';
  const expiresAtLabel = formatDateTimeVN(order.expiresAt);
  const expiredAtLabel = formatDateTimeVN(order.expiredAt || order.expiresAt);
  const refundedAtLabel = formatDateTimeVN(order.refundedAt);

  const templates = {
    created: order.status === 'pending'
      ? {
          subject: `[Đi Trốn] Đã tiếp nhận đơn ${code} (chờ xác nhận)`,
          heading: 'Đặt phòng thành công — đang chờ xác nhận',
          color: '#d97706',
          intro: expiresAtLabel
            ? `Đi Trốn đã tiếp nhận yêu cầu đặt phòng của bạn. Đơn được giữ chỗ đến ${expiresAtLabel} để chờ chủ nhà / quản trị viên đối soát và duyệt đơn.`
            : 'Đi Trốn đã tiếp nhận yêu cầu đặt phòng của bạn. Đơn đang chờ chủ nhà / quản trị viên đối soát thanh toán và duyệt đơn.',
          statusLabel: 'Chờ xác nhận',
        }
      : {
          subject: `[Đi Trốn] Đặt phòng thành công — Mã đơn ${code}`,
          heading: 'Đặt phòng thành công!',
          color: '#16a34a',
          intro: 'Cảm ơn bạn đã đặt chỗ nghỉ tại Đi Trốn. Đơn đặt phòng của bạn đã được ghi nhận và xác nhận.',
          statusLabel: 'Đã xác nhận',
        },
    confirmed: {
      subject: `[Đi Trốn] Đơn ${code} đã được xác nhận`,
      heading: 'Đơn đặt phòng đã được xác nhận',
      color: '#16a34a',
      intro: order.paymentStatus === 'paid'
        ? 'Đơn đặt phòng và thanh toán của bạn đã được xác nhận thành công. Chúc bạn có chuyến đi thật vui!'
        : 'Đơn đặt phòng của bạn đã được xác nhận thành công. Chúc bạn có chuyến đi thật vui!',
      statusLabel: 'Đã xác nhận',
    },
    completed: {
      subject: `[Đi Trốn] Cảm ơn bạn đã lưu trú — Đơn ${code}`,
      heading: 'Chuyến đi đã hoàn thành',
      color: '#2563eb',
      intro: 'Cảm ơn bạn đã đồng hành cùng Đi Trốn. Hy vọng bạn đã có kỳ nghỉ thật trọn vẹn và hẹn gặp lại trong chuyến đi tiếp theo!',
      statusLabel: 'Đã hoàn thành',
    },
    cancelled: {
      subject: `[Đi Trốn] Đơn đặt phòng ${code} đã bị hủy`,
      heading: 'Đơn đặt phòng đã được hủy',
      color: '#dc2626',
      intro: order.paymentStatus === 'refund_pending'
        ? 'Đơn đặt phòng dưới đây đã được hủy. Do đơn đã thanh toán trước, yêu cầu hoàn tiền đang được chuyển sang trạng thái Chờ hoàn tiền để chủ nhà / quản trị viên xử lý.'
        : 'Đơn đặt phòng dưới đây đã được hủy trên hệ thống. Nếu bạn cần hỗ trợ thêm, vui lòng liên hệ chủ nhà hoặc phản hồi lại email này.',
      statusLabel: 'Đã hủy',
    },
    expired: {
      subject: `[Đi Trốn] Đơn ${code} đã hết hạn giữ chỗ`,
      heading: 'Đơn đặt phòng đã hết hạn giữ chỗ',
      color: '#6b7280',
      intro: voucherCode
        ? `Đơn đặt phòng không được xác nhận trong thời hạn giữ chỗ nên hệ thống đã tự động giải phóng lịch phòng. Lượt sử dụng mã ưu đãi ${voucherCode} cũng đã được hoàn lại cho bạn.`
        : 'Đơn đặt phòng không được xác nhận trong thời hạn giữ chỗ nên hệ thống đã tự động giải phóng lịch phòng. Bạn có thể đặt lại nếu vẫn có nhu cầu lưu trú.',
      statusLabel: 'Đã hết hạn giữ chỗ',
    },
    refunded: {
      subject: `[Đi Trốn] Đã hoàn tiền cho đơn ${code}`,
      heading: 'Xác nhận đã hoàn tiền',
      color: '#0f766e',
      intro: `Đi Trốn xác nhận đã hoàn tiền số tiền ${totalFormatted} cho đơn đặt phòng ${code}. Nếu chưa thấy tiền về tài khoản sau vài ngày làm việc, vui lòng liên hệ chủ nhà hoặc phản hồi lại email này.`,
      statusLabel: 'Đã hoàn tiền',
    },
  };

  const template = templates[eventType];
  if (!template) return null;

  const detailRows = [
    ['Mã đơn', code],
    ['Trạng thái', template.statusLabel],
    ['Chỗ nghỉ', stayName],
    ...(place ? [['Địa điểm', place]] : []),
    ['Nhận phòng', `${checkin} · ${checkinTime}`],
    ['Trả phòng', `${checkout} · ${checkoutTime}`],
    ['Thời gian & khách', `${nights} đêm · ${rooms} phòng · ${guests}`],
    ['Thanh toán', paymentMethod],
    ...(paymentStatusLabel ? [['Trạng thái thanh toán', paymentStatusLabel]] : []),
    ...(eventType === 'created' && order.status === 'pending' && expiresAtLabel ? [['Hạn giữ chỗ', expiresAtLabel]] : []),
    ...(eventType === 'expired' && expiredAtLabel ? [['Thời điểm hết hạn', expiredAtLabel]] : []),
    ...(eventType === 'refunded' && refundedAtLabel ? [['Thời điểm hoàn tiền', refundedAtLabel]] : []),
    ...(voucherCode ? [['Voucher', `${voucherCode} (giảm ${formatCurrency(discountAmount)})`]] : []),
    ['Tổng tiền', totalFormatted],
    ...(order.invoiceRequested && order.invoiceInfo?.companyName
      ? [['Hóa đơn VAT', `${order.invoiceInfo.companyName} · MST: ${order.invoiceInfo.taxCode}`]]
      : []),
    ...(ownerEmail ? [['Liên hệ chủ nhà', ownerEmail]] : []),
    ...(note ? [['Ghi chú', note]] : []),
  ];

  const rowsHtml = detailRows
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#6b7280;width:36%;font-size:14px;">${escapeHtml(label)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#111827;font-weight:600;font-size:14px;">${escapeHtml(value)}</td>
        </tr>`
    )
    .join('');

  const textLines = [
    `Xin chào ${guestName},`,
    '',
    template.intro,
    '',
    ...detailRows.map(([label, value]) => `- ${label}: ${value}`),
    '',
    'Trân trọng,',
    'Đội ngũ Đi Trốn',
  ];

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
      <div style="background:${template.color};padding:20px 24px;color:#ffffff;">
        <p style="margin:0 0 4px;font-size:12px;letter-spacing:1px;text-transform:uppercase;opacity:0.9;">Đi Trốn</p>
        <h2 style="margin:0;font-size:20px;line-height:1.3;">${escapeHtml(template.heading)}</h2>
      </div>
      <div style="padding:24px;color:#1f2937;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 12px;">Xin chào <strong>${escapeHtml(guestName)}</strong>,</p>
        <p style="margin:0 0 20px;">${escapeHtml(template.intro)}</p>
        <table style="width:100%;border-collapse:collapse;background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;">
          ${rowsHtml}
        </table>
        <p style="margin:20px 0 0;color:#6b7280;font-size:13px;">Đây là email tự động từ hệ thống đặt phòng <strong>Đi Trốn</strong>.</p>
      </div>
    </div>
  `;

  return {
    subject: template.subject,
    text: textLines.join('\n'),
    html,
  };
};

const sendOrderStatusEmail = async (order, eventType, defaults = {}) => {
  const target = { type: 'order', id: order?.orderCode || String(order?._id || '') };
  try {
    const mailConfig = getTransporter();
    if (!mailConfig) {
      console.warn('[Mail] Bỏ qua gửi mail vì chưa cấu hình MAIL_USER / MAIL_PASS trong file .env');
      logSecurityEvent({
        event: 'MAIL_SKIPPED',
        severity: 'INFO',
        category: 'MAIL',
        outcome: 'SUCCESS',
        target,
        detail: { eventType, reason: 'MAIL_NOT_CONFIGURED' },
      });
      return { sent: false, skipped: true };
    }

    const recipient = String(order?.guestEmail || '').trim().toLowerCase();
    if (!isValidSingleEmail(recipient)) {
      console.warn('[Mail] Bỏ qua gửi mail vì email khách không hợp lệ:', order?.orderCode);
      logSecurityEvent({
        event: 'MAIL_RECIPIENT_BLOCKED',
        severity: 'WARN',
        category: 'MAIL',
        outcome: 'BLOCKED',
        target,
        detail: { eventType, recipient },
      });
      return { sent: false, skipped: true };
    }

    const content = buildEmailContent(order, eventType, defaults);
    if (!content) {
      return { sent: false, skipped: true };
    }

    const fromName = (process.env.MAIL_FROM_NAME || 'Đi Trốn')
      .replace(/[\r\n"]/g, ' ')
      .trim() || 'Đi Trốn';
    const safeSubject = String(content.subject || '').replace(/[\r\n]+/g, ' ').trim();

    await mailConfig.transporter.sendMail({
      from: `"${fromName}" <${mailConfig.user}>`,
      to: recipient,
      subject: safeSubject,
      text: content.text,
      html: content.html,
    });

    console.log(`[Mail] Đã gửi mail (${eventType}) cho đơn ${order.orderCode || order._id} tới ${recipient}`);
    logSecurityEvent({
      event: 'MAIL_SENT',
      severity: 'INFO',
      category: 'MAIL',
      outcome: 'SUCCESS',
      target,
      detail: { eventType, recipient },
    });
    return { sent: true };
  } catch (error) {
    console.error(`[Mail] Gửi mail thất bại (${eventType}) cho đơn ${order?.orderCode || order?._id}:`, error.message);
    logSecurityEvent({
      event: 'MAIL_FAILED',
      severity: 'WARN',
      category: 'MAIL',
      outcome: 'FAILED',
      target,
      detail: { eventType, error: error.message },
    });
    return { sent: false, error: error.message };
  }
};

module.exports = { sendOrderStatusEmail };
