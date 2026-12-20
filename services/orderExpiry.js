const Order = require('../models/Order');
const { releaseVoucherForOrder } = require('./voucherService');
const { logSecurityEvent } = require('./auditLogger');

let inFlightExpiry = null;

async function runExpirySweep() {
  const now = new Date();
  const nowMs = now.getTime();
  const pendingOrders = await Order.find({ status: 'pending' });
  const expiredOrders = [];

  for (const order of pendingOrders) {
    if (!order.expiresAt) continue;
    const expiresMs = new Date(order.expiresAt).getTime();
    if (!Number.isFinite(expiresMs) || expiresMs > nowMs) continue;

    const nextPaymentStatus = order.paymentStatus === 'paid' ? 'refund_pending' : 'not_required';
    const updated = await Order.findByIdAndUpdate(order._id, {
      status: 'expired',
      paymentStatus: nextPaymentStatus,
      expiredAt: now,
    }, { new: true });

    if (updated) {
      expiredOrders.push(updated);
      await releaseVoucherForOrder(String(order._id), null, 'ORDER_HOLD_EXPIRED');
      logSecurityEvent({
        event: 'ORDER_HOLD_EXPIRED',
        severity: 'INFO',
        category: 'ORDER',
        outcome: 'SUCCESS',
        actor: { id: 'system', email: 'system', role: 'system' },
        target: { type: 'order', id: order.orderCode || String(order._id) },
        detail: {
          paymentMethod: order.paymentMethod,
          previousPaymentStatus: order.paymentStatus,
          paymentStatus: nextPaymentStatus,
          expiresAt: new Date(expiresMs).toISOString(),
        },
      });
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
