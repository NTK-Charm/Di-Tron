const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SENSITIVE_KEY_PATTERN = /password|pass|token|secret|authorization|cookie|jwt|apikey|api_key|credit|cvv/i;

function getLogFilePath() {
  return process.env.AUDIT_LOG_PATH
    ? path.resolve(process.env.AUDIT_LOG_PATH)
    : path.join(__dirname, '../logs/security-audit.log');
}

function ensureLogDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function cleanString(value) {
  return String(value ?? '').replace(/[\r\n\t\x00-\x1F\x7F]+/g, ' ').trim();
}

function redactValue(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (depth > 5) return '[MAX_DEPTH]';

  if (typeof value === 'string') {
    if (/^data:image\//i.test(value)) return '[IMAGE_DATA]';
    const cleaned = cleanString(value);
    if (cleaned.length > 500) return `${cleaned.slice(0, 500)}...[TRUNCATED]`;
    return cleaned;
  }

  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactValue(item, depth + 1, seen));
  }

  if (typeof value === 'object') {
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);
    const result = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = redactValue(val, depth + 1, seen);
      }
    }
    return result;
  }

  return String(value);
}

function getClientIp(req) {
  if (!req) return 'system';
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return cleanString(forwarded.split(',')[0]);
  }
  return cleanString(req.ip || req.socket?.remoteAddress || 'unknown');
}

function formatActor(actor) {
  if (!actor || typeof actor !== 'object') {
    return { id: null, email: 'anonymous', role: 'anonymous' };
  }
  return {
    id: actor._id ? String(actor._id) : (actor.id ? String(actor.id) : null),
    email: cleanString(actor.email || 'anonymous').toLowerCase(),
    role: cleanString(actor.role || 'anonymous'),
  };
}

function logSecurityEvent({
  event,
  severity = 'INFO',
  category = 'SECURITY',
  outcome = 'SUCCESS',
  actor,
  req,
  target = null,
  detail = {},
} = {}) {
  const entry = {
    id: `log_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    requestId: req?.requestId || null,
    severity: ['INFO', 'WARN', 'CRITICAL'].includes(severity) ? severity : 'INFO',
    category: cleanString(category || 'SECURITY').toUpperCase(),
    event: cleanString(event || 'UNKNOWN_EVENT'),
    outcome: ['SUCCESS', 'BLOCKED', 'FAILED'].includes(outcome) ? outcome : 'SUCCESS',
    actor: formatActor(actor !== undefined ? actor : req?.user),
    ip: getClientIp(req),
    method: req?.method || null,
    path: req ? cleanString((req.originalUrl || req.url || '').split('?')[0]) : null,
    userAgent: req?.get ? cleanString(req.get('user-agent') || '').slice(0, 160) : null,
    target: target ? redactValue(target) : null,
    detail: redactValue(detail || {}),
  };

  try {
    const filePath = getLogFilePath();
    ensureLogDir(filePath);
    fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch (err) {
    console.error('[AuditLog] Không thể ghi log bảo mật:', err.message);
  }

  return entry;
}

function queryAuditLogs({ severity, category, event, actor, outcome, q, limit = 100 } = {}) {
  const filePath = getLogFilePath();
  if (!fs.existsSync(filePath)) {
    return { total: 0, logs: [] };
  }

  let lines = [];
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    lines = raw.split(/\r?\n/).filter(Boolean);
  } catch (err) {
    console.error('[AuditLog] Không thể đọc log bảo mật:', err.message);
    return { total: 0, logs: [] };
  }

  const parsed = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      parsed.push(JSON.parse(lines[i]));
    } catch {
      // Bỏ qua dòng hỏng nếu có
    }
  }

  const sevFilter = severity ? String(severity).trim().toUpperCase() : '';
  const catFilter = category ? String(category).trim().toUpperCase() : '';
  const eventFilter = event ? String(event).trim().toUpperCase() : '';
  const outcomeFilter = outcome ? String(outcome).trim().toUpperCase() : '';
  const actorFilter = actor ? String(actor).trim().toLowerCase() : '';
  const qFilter = q ? String(q).trim().toLowerCase() : '';

  const filtered = parsed.filter((entry) => {
    if (sevFilter && sevFilter !== 'ALL' && entry.severity !== sevFilter) return false;
    if (catFilter && catFilter !== 'ALL' && entry.category !== catFilter) return false;
    if (eventFilter && !String(entry.event || '').toUpperCase().includes(eventFilter)) return false;
    if (outcomeFilter && outcomeFilter !== 'ALL' && entry.outcome !== outcomeFilter) return false;
    if (actorFilter) {
      const actorText = `${entry.actor?.email || ''} ${entry.actor?.id || ''} ${entry.actor?.role || ''}`.toLowerCase();
      if (!actorText.includes(actorFilter)) return false;
    }
    if (qFilter) {
      const searchable = JSON.stringify({
        event: entry.event,
        category: entry.category,
        actor: entry.actor,
        path: entry.path,
        ip: entry.ip,
        target: entry.target,
        detail: entry.detail,
      }).toLowerCase();
      if (!searchable.includes(qFilter)) return false;
    }
    return true;
  });

  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));
  return {
    total: filtered.length,
    logs: filtered.slice(0, safeLimit),
  };
}

function readRawAuditLog() {
  const filePath = getLogFilePath();
  if (!fs.existsSync(filePath)) return '';
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

module.exports = {
  logSecurityEvent,
  queryAuditLogs,
  readRawAuditLog,
  getLogFilePath,
  getClientIp,
};
