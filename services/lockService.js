// Shared in-process mutex locks so order creation, status updates, expiry sweep,
// and voucher admin CRUD always coordinate on the exact same lock instances.
const lockQueues = new Map();

async function withKeyLock(key, task) {
  const lockKey = String(key || '');
  if (!lockKey) return task();

  const prev = lockQueues.get(lockKey) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  const chain = prev.then(() => next);
  lockQueues.set(lockKey, chain);

  await prev;
  try {
    return await task();
  } finally {
    release();
    if (lockQueues.get(lockKey) === chain) {
      lockQueues.delete(lockKey);
    }
  }
}

async function withLocks(keys, task) {
  const uniqueSorted = [...new Set(keys.filter(Boolean).map(String))].sort();
  const runAt = (index) => {
    if (index >= uniqueSorted.length) return task();
    return withKeyLock(uniqueSorted[index], () => runAt(index + 1));
  };
  return runAt(0);
}

const stayLockKey = (stayId) => (stayId ? `stay:${String(stayId)}` : '');
const voucherLockKey = (code) => {
  const normalized = String(code || '').trim().toUpperCase();
  return normalized ? `voucher:${normalized}` : '';
};

const withStayLock = (stayId, task) => withKeyLock(stayLockKey(stayId), task);
const withVoucherLock = (code, task) => withKeyLock(voucherLockKey(code), task);

// Fixed lock hierarchy: stay:* before voucher:* (prevents deadlock)
const withStayAndVoucherLock = (stayId, voucherCode, task) => {
  const sKey = stayLockKey(stayId);
  const vKey = voucherLockKey(voucherCode);
  if (sKey && vKey) {
    return withKeyLock(sKey, () => withKeyLock(vKey, task));
  }
  return withKeyLock(sKey || vKey, task);
};

module.exports = {
  withKeyLock,
  withLocks,
  stayLockKey,
  voucherLockKey,
  withStayLock,
  withVoucherLock,
  withStayAndVoucherLock,
};
