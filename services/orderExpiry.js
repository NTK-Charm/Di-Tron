const Order = require('../models/Order');
const { withStayAndVoucherLock } = require('./lockService');
const { releaseVoucherForOrder } = require('./voucherService');
const { logSecurityEvent } = require('./auditLogger');
const { getSystemConfig } = require('./configService');
const { sendOrderStatusEmail } = require('./mailService');

let inFlightExpiry = null;

async function expireSingleOrder(candidate, now) {
  const nowMs = now.getTime();
  return withStayAndVoucherLock(candidate.stayId, candidate.voucherCode, async () => {
    const freshOrder = await Order.findById(candidate._id).catch(() => null);
    if (!freshOrder || freshOrder.status !== 'pending' || !freshOrder.expiresAt) return null;

    const expiresMs = new Date(freshOrder.expiresAt).getTime();
    if (!Number.isFinite(expiresMs) || expiresMs > nowMs) return null;

    const nextPaymentStatus = freshOrder.paymentStatus === 'paid' ? 'refund_pending' : 'not_required';
    const updated = await Order.findOneAndUpdate(
      { _id: freshOrder._id, status: 'pending' },
      {
        status: 'expired',
        paymentStatus: nextPaymentStatus,
        expiredAt: now,
      },
      { new: true },
    );

    if (!updated) return null;

    await releaseVoucherForOrder(String(updated._id), null, 'ORDER_HOLD_EXPIRED');
    logSecurityEvent({
      event: 'ORDER_HOLD_EXPIRED',
      severity: 'INFO',
      category: 'ORDER',
      outcome: 'SUCCESS',
      actor: { id: 'system', email: 'system', role: 'system' },
      target: { type: 'order', id: updated.orderCode || String(updated._id) },
      detail: {
        paymentMethod: updated.paymentMethod,
        previousPaymentStatus: freshOrder.paymentStatus,
        paymentStatus: nextPaymentStatus,
        expiresAt: new Date(expiresMs).toISOString(),
      },
    });
    return updated;
  });
}

async function runExpirySweep() {
  const now = new Date();
  const nowMs = now.getTime();
  const pendingOrders = await Order.find({ status: 'pending' });
  const expiredOrders = [];

  for (const order of pendingOrders) {
    if (!order.expiresAt) continue;
    const expiresMs = new Date(order.expiresAt).getTime();
    if (!Number.isFinite(expiresMs) || expiresMs > nowMs) continue;

    try {
      const updated = await expireSingleOrder(order, now);
      if (updated) expiredOrders.push(updated);
    } catch (err) {
      logSecurityEvent({
        event: 'ORDER_HOLD_EXPIRY_ERROR',
        severity: 'CRITICAL',
        category: 'ORDER',
        outcome: 'FAILED',
        actor: { id: 'system', email: 'system', role: 'system' },
        target: { type: 'order', id: order.orderCode || String(order._id) },
        detail: { message: err?.message || 'Unknown expiry error' },
      });
    }
  }

  if (expiredOrders.length > 0) {
    let config = {};
    try {
      config = await getSystemConfig();
    } catch {
      config = {};
    }
    for (const expiredOrder of expiredOrders) {
      sendOrderStatusEmail(expiredOrder, 'expired', config);
    }
  }

  return expiredOrders;
}

async function expireStalePendingOrders() {
  if (inFlightExpiry) return inFlightExpiry;
  inFlightExpiry = runExpirySweep().finally(() => {
    inFlightExpiry = null;
  });
  return inFlightExpiry;
}

module.exports = { expireStalePendingOrders };
