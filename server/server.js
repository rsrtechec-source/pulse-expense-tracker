require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server: SocketServer } = require('socket.io');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Pool } = require('pg');
const { aggregateDashboard } = require('./dashboardStats');
const { extractReceiptDetails } = require('./receiptOcr');
const { isEmailConfigured, sendPasswordResetEmail } = require('./mailer');
const {
  getSheetsStatus,
  syncExpenseUpsert,
  syncExpenseDelete,
  syncAllExpensesToSheets,
  processPendingSheetsQueue,
} = require('./sheetsSync');

const PAYMENT_TYPES = ['UPI', 'CASH', 'Card', 'Credit Card', 'Debit Card', 'Bank Transfer', 'Cheque', 'Other'];
const CATEGORIES = [
  'Materials/Labour',
  'Carpentry/Labour',
  'Professional Fees',
  'Office',
  'Office Supplies',
  'Utilities',
  'Transport',
  'Painting',
  'Travel',
  'Food',
  'Accommodation',
  'Software',
  'Marketing',
  'Salary',
  'Equipment',
  'Other',
];
const USER_ROLES = new Set(['admin', 'manager', 'employee', 'customer']);
const ALLOWED_RECEIPT_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_AMOUNT = 9999999999.99;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hashResetToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function createRateLimiter(maxHits, windowMs) {
  const buckets = new Map();
  return function checkRateLimit(key) {
    const now = Date.now();
    const hits = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (hits.length >= maxHits) {
      buckets.set(key, hits);
      return false;
    }
    hits.push(now);
    buckets.set(key, hits);
    return true;
  };
}

function isValidCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function isValidReceiptReference(value) {
  if (value === null || value === undefined || value === '') {
    return true;
  }
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return true;
  }
  if (/^(file|content|ph|assets-library):/i.test(trimmed)) {
    return false;
  }
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/api/receipts/')) {
    return true;
  }
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizePaymentType(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === 'upi') return 'UPI';
  if (lower === 'cash') return 'CASH';
  if (lower === 'card') return 'Card';
  if (lower === 'credit card') return 'Credit Card';
  if (lower === 'debit card') return 'Debit Card';
  if (lower === 'bank transfer' || lower === 'neft' || lower === 'rtgs' || lower === 'imps') return 'Bank Transfer';
  if (lower === 'cheque' || lower === 'check') return 'Cheque';
  if (lower === 'other') return 'Other';
  return raw.slice(0, 40);
}

function normalizeCategory(value) {
  const raw = String(value || '').trim();
  if (!raw) return 'Other';
  const match = CATEGORIES.find((c) => c.toLowerCase() === raw.toLowerCase());
  return match || raw.slice(0, 80);
}

function validateExpense(body) {
  const errors = [];
  const project = String(body.project || '').trim();
  const amount = Number(body.amount);
  const date = String(body.date || '').trim();
  const paymentType = normalizePaymentType(body.paymentType);
  const category = normalizeCategory(body.category);
  const paidBy = String(body.paidBy || '').trim();
  const paidByConsolidated = String(body.paidByConsolidated || '').trim();
  const paidFor = String(body.paidFor || '').trim();
  const vendor = String(body.vendor || '').trim();
  const receipt = body.receipt === undefined || body.receipt === null ? null : String(body.receipt).trim() || null;

  if (!project) errors.push('Project name is required.');
  if (project.length > 180) errors.push('Project name must be 180 characters or fewer.');
  if (!Number.isFinite(amount) || amount <= 0) errors.push('Amount must be greater than zero.');
  else if (amount > MAX_AMOUNT) errors.push('Amount exceeds the maximum supported limit.');
  if (!isValidCalendarDate(date)) errors.push('Expense date must be a valid calendar date in YYYY-MM-DD format.');
  if (!paymentType) errors.push('Payment type is required.');
  if (!paidBy) errors.push('Paid By is required.');
  if (paidBy.length > 160) errors.push('Paid By must be 160 characters or fewer.');
  if (paidByConsolidated.length > 160) errors.push('Consolidated Paid By must be 160 characters or fewer.');
  if (!paidFor && !vendor) errors.push('Paid For is required.');
  if (paidFor.length > 160) errors.push('Paid For must be 160 characters or fewer.');
  if (vendor.length > 180) errors.push('Vendor must be 180 characters or fewer.');
  if (!isValidReceiptReference(receipt)) {
    errors.push('Receipt must be a valid uploaded HTTP(S) URL or /api/receipts path, not a temporary device file path.');
  }

  return {
    errors,
    normalized: {
      project,
      amount: Math.round(amount * 100) / 100,
      date,
      paymentType: paymentType || 'Other',
      category: category || 'Other',
      description: String(body.description || '').trim(),
      paidBy,
      paidByConsolidated,
      paidFor: paidFor || vendor,
      vendor,
      receipt,
    },
  };
}

function parsePositiveId(rawId) {
  if (!/^\d+$/.test(String(rawId || ''))) {
    return null;
  }
  const num = Number(rawId);
  return Number.isSafeInteger(num) && num > 0 ? String(rawId) : null;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64Url(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function signJwt(payload, secret, ttlSeconds = 7 * 24 * 60 * 60) {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = toBase64Url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }));
  const data = `${header}.${body}`;
  const sig = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${data}.${sig}`;
}

function verifyJwt(token, secret) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const data = `${headerB64}.${payloadB64}`;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const a = Buffer.from(sigB64);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(fromBase64Url(payloadB64));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

const selectFields = `
  e.id,
  e.project_name AS project,
  e.amount::float8 AS amount,
  to_char(e.expense_date, 'YYYY-MM-DD') AS date,
  e.payment_type AS "paymentType",
  e.category,
  e.description,
  e.paid_by AS "paidBy",
  e.paid_by_consolidated AS "paidByConsolidated",
  e.paid_for AS "paidFor",
  e.vendor,
  e.receipt_url AS receipt,
  e.created_by AS "createdById",
  u.name AS "createdByName",
  u.email AS "createdByEmail",
  e.archived_at AS "archivedAt",
  e.sheets_sync_status AS "sheetsSyncStatus",
  e.sheets_sync_error AS "sheetsSyncError",
  e.created_at AS "createdAt",
  e.updated_at AS "updatedAt"
`;

function sanitizeUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    active: row.active,
    createdAt: row.createdAt || row.created_at,
  };
}

function isSentinelAll(val, allLabel) {
  const s = String(val || '').trim();
  return !s || s.toLowerCase() === 'all' || s.toLowerCase() === allLabel.toLowerCase();
}

function buildExpenseFilterWhere(query = {}) {
  const project = query.projectName !== undefined ? query.projectName : query.project;
  const username = query.username;
  const paidByGroup = query.paidByGroup;
  const createdBy = query.createdBy;
  const startDate = query.startDate !== undefined ? query.startDate : query.from;
  const endDate = query.endDate !== undefined ? query.endDate : query.to;
  const category = query.category;
  const paymentType = query.paymentType;
  const vendor = query.vendor;
  const q = query.q;
  const includeArchived = String(query.includeArchived || '').toLowerCase() === 'true';

  const cleanStart = startDate ? String(startDate).trim() : '';
  const cleanEnd = endDate ? String(endDate).trim() : '';

  if (cleanStart && !isValidCalendarDate(cleanStart)) {
    return { error: 'Invalid "startDate". Use YYYY-MM-DD format.' };
  }
  if (cleanEnd && !isValidCalendarDate(cleanEnd)) {
    return { error: 'Invalid "endDate". Use YYYY-MM-DD format.' };
  }
  if (cleanStart && cleanEnd && cleanStart > cleanEnd) {
    return { error: 'Start date must not be later than end date.' };
  }

  const values = [];
  const conditions = [];
  const add = (value, sql) => {
    values.push(value);
    conditions.push(sql.replace('?', `$${values.length}`));
  };

  if (!includeArchived) {
    conditions.push('e.archived_at IS NULL');
  }
  if (!isSentinelAll(project, 'All Projects')) {
    add(String(project).trim(), 'e.project_name = ?');
  }
  if (!isSentinelAll(username, 'All Users')) {
    add(String(username).trim(), 'e.paid_by = ?');
  }
  if (!isSentinelAll(paidByGroup, 'All Users')) {
    add(String(paidByGroup).trim(), 'e.paid_by_consolidated = ?');
  }
  if (!isSentinelAll(createdBy, 'All Users')) {
    const uid = parsePositiveId(createdBy);
    if (!uid) return { error: 'Invalid createdBy user ID.' };
    add(uid, 'e.created_by = ?');
  }
  if (!isSentinelAll(category, 'All Categories')) {
    add(String(category).trim(), 'e.category = ?');
  }
  if (!isSentinelAll(paymentType, 'All Payment Types')) {
    add(String(paymentType).trim(), 'e.payment_type = ?');
  }
  if (!isSentinelAll(vendor, 'All Vendors')) {
    add(String(vendor).trim(), 'e.vendor = ?');
  }
  if (cleanStart) {
    add(cleanStart, 'e.expense_date >= ?::date');
  }
  if (cleanEnd) {
    add(cleanEnd, 'e.expense_date <= ?::date');
  }
  if (q && String(q).trim()) {
    values.push(`%${String(q).trim()}%`);
    const p = `$${values.length}`;
    conditions.push(
      `(e.project_name ILIKE ${p} OR e.description ILIKE ${p} OR e.paid_by ILIKE ${p} OR e.paid_by_consolidated ILIKE ${p} OR e.paid_for ILIKE ${p} OR e.vendor ILIKE ${p} OR e.category ILIKE ${p} OR e.payment_type ILIKE ${p} OR COALESCE(u.name, '') ILIKE ${p})`,
    );
  }

  const sortMap = {
    newest: 'e.expense_date DESC, e.created_at DESC, e.id DESC',
    oldest: 'e.expense_date ASC, e.created_at ASC, e.id ASC',
    highest: 'e.amount DESC, e.expense_date DESC, e.created_at DESC, e.id DESC',
    lowest: 'e.amount ASC, e.expense_date DESC, e.created_at DESC, e.id DESC',
  };
  const orderBy = sortMap[String(query.sort || 'newest').toLowerCase()] || sortMap.newest;

  return {
    whereSql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    values,
    orderBy,
    startDate: cleanStart,
    endDate: cleanEnd,
  };
}

function createApp(pool, options = {}) {
  const app = express();
  const jwtSecret =
    options.jwtSecret ||
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'production'
      ? null
      : crypto.createHash('sha256').update('pulse-dev-secret-change-me').digest('hex'));

  if (!jwtSecret) {
    throw new Error('JWT_SECRET environment variable is required in production.');
  }

  const allowedOrigins = (process.env.CORS_ORIGIN || '*')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const receiptScanner = options.extractReceiptDetails || extractReceiptDetails;
  const resetEmailSender = options.sendResetEmail || (isEmailConfigured() ? sendPasswordResetEmail : null);
  const checkForgotRate = createRateLimiter(options.forgotLimit || 5, options.forgotWindowMs || 15 * 60 * 1000);
  const checkResetRate = createRateLimiter(options.resetLimit || 10, options.resetWindowMs || 15 * 60 * 1000);

  let ioInstance = null;
  function broadcastWorkspaceEvent(eventName, payload) {
    if (!ioInstance) return;
    ioInstance.to('workspace:default').emit(eventName, payload);
    ioInstance.to('workspace:default').emit('expense:changed', { event: eventName, ...payload });
  }

  app.attachSocket = function attachSocket(httpServer) {
    const io = new SocketServer(httpServer, {
      cors: {
        origin: allowedOrigins.includes('*') ? '*' : allowedOrigins,
        methods: ['GET', 'POST'],
      },
    });

    io.use(async (socket, next) => {
      try {
        const token = String(socket.handshake.auth?.token || socket.handshake.query?.token || '').trim();
        if (!token) return next(new Error('Authentication required.'));
        const claims = verifyJwt(token, jwtSecret);
        if (!claims || !claims.sub) return next(new Error('Invalid session token.'));
        const userRes = await pool.query(
          'SELECT id, name, email, role, active, created_at AS "createdAt" FROM users WHERE id = $1',
          [claims.sub],
        );
        if (!userRes.rowCount || !userRes.rows[0].active) {
          return next(new Error('Account unavailable or inactive.'));
        }
        socket.user = sanitizeUser(userRes.rows[0]);
        next();
      } catch (err) {
        next(new Error(err instanceof Error ? err.message : 'Socket authentication failed.'));
      }
    });

    io.on('connection', (socket) => {
      socket.join('workspace:default');
      socket.emit('workspace:connected', {
        workspace: 'default',
        user: socket.user,
      });
    });

    ioInstance = io;
    return io;
  };

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(cors({ origin: allowedOrigins.includes('*') ? '*' : allowedOrigins }));
  app.use(express.json({ limit: '1mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
      if (!ALLOWED_RECEIPT_MIMES.has(file.mimetype)) {
        const err = new Error('Only JPG, PNG, WEBP or PDF receipts are supported.');
        err.status = 400;
        return callback(err);
      }
      callback(null, true);
    },
  });

  function extractToken(req) {
    const authHeader = req.get('authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    if (typeof req.query.token === 'string' && req.query.token.trim()) {
      return req.query.token.trim();
    }
    return null;
  }

  async function recordAuditLog(expenseId, user, action, snapshot) {
    try {
      await pool.query(
        `INSERT INTO expense_audit_logs (expense_id, actor_id, actor_name, action, snapshot)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [
          expenseId ? Number(expenseId) : null,
          user ? user.id : null,
          user ? user.name : 'System',
          action,
          JSON.stringify(snapshot || {}),
        ],
      );
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.error('[Audit log insert skipped]', err.message);
      }
    }
  }

  async function requireAuth(req, res, next) {
    try {
      const token = extractToken(req);
      if (!token) {
        return res.status(401).json({ error: 'Authentication required. Please sign in.' });
      }
      const claims = verifyJwt(token, jwtSecret);
      if (!claims || !claims.sub) {
        return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      }
      const result = await pool.query(
        'SELECT id, name, email, role, active, created_at AS "createdAt" FROM users WHERE id = $1',
        [claims.sub],
      );
      if (!result.rowCount) {
        return res.status(401).json({ error: 'Account no longer exists.' });
      }
      const user = result.rows[0];
      if (!user.active) {
        return res.status(403).json({ error: 'Your account has been deactivated by an administrator.' });
      }
      req.user = sanitizeUser(user);
      next();
    } catch (error) {
      next(error);
    }
  }

  function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator permission required.' });
    }
    next();
  }

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      const sheets = await getSheetsStatus(pool);
      res.json({
        ok: true,
        database: 'connected',
        storage: 'postgres-receipts',
        auth: 'jwt',
        realtime: 'socket.io',
        emailConfigured: Boolean(resetEmailSender),
        googleSheets: sheets,
      });
    } catch {
      res.status(503).json({ ok: false, database: 'disconnected', error: 'Database connection failed.' });
    }
  });

  app.post('/api/sheets/sync', requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT ${selectFields} FROM expenses e LEFT JOIN users u ON u.id = e.created_by WHERE e.archived_at IS NULL ORDER BY e.expense_date DESC, e.created_at DESC, e.id DESC`,
      );
      await syncAllExpensesToSheets(result.rows, pool);
      res.json({ synced: true, count: result.rows.length });
    } catch (error) {
      if (error instanceof Error && error.message.includes('GOOGLE_SHEETS_WEBHOOK_URL')) {
        return res.status(400).json({ error: error.message });
      }
      next(error);
    }
  });

  app.post('/api/sheets/retry', requireAuth, async (_req, res, next) => {
    try {
      const result = await processPendingSheetsQueue(pool, { force: true });
      res.json({ ...result, googleSheets: await getSheetsStatus(pool) });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/register', async (req, res, next) => {
    try {
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!name || name.length > 120) {
        return res.status(400).json({ error: 'Full name is required (up to 120 characters).' });
      }
      if (!EMAIL_REGEX.test(email) || email.length > 190) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      }

      const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
      if (existing.rowCount > 0) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const countRes = await pool.query('SELECT COUNT(*)::int AS count FROM users');
      const role = countRes.rows[0].count === 0 ? 'admin' : 'employee';
      const passwordHash = hashPassword(password);

      const inserted = await pool.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, email, role, active, created_at AS "createdAt"`,
        [name, email, passwordHash, role],
      );
      const user = sanitizeUser(inserted.rows[0]);
      const token = signJwt({ sub: String(user.id), role: user.role }, jwtSecret);
      res.status(201).json({ token, user });
    } catch (error) {
      if (error && error.code === '23505') {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
      next(error);
    }
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!EMAIL_REGEX.test(email) || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const result = await pool.query(
        'SELECT id, name, email, password_hash, role, active, created_at AS "createdAt" FROM users WHERE email = $1',
        [email],
      );
      if (!result.rowCount) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const row = result.rows[0];
      if (!verifyPassword(password, row.password_hash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      if (!row.active) {
        return res.status(403).json({ error: 'Your account has been deactivated by an administrator.' });
      }

      const user = sanitizeUser(row);
      const token = signJwt({ sub: String(user.id), role: user.role }, jwtSecret);
      res.json({ token, user });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/forgot-password', async (req, res, next) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!EMAIL_REGEX.test(email) || email.length > 190) {
        return res.status(400).json({ error: 'Please enter a valid registered email address.' });
      }

      const clientIp = req.ip || 'unknown';
      if (!checkForgotRate(`ip:${clientIp}`) || !checkForgotRate(`email:${email}`)) {
        return res.status(429).json({
          error: 'Too many password reset requests. Please wait 15 minutes before trying again.',
        });
      }

      if (!resetEmailSender) {
        return res.status(503).json({
          configured: false,
          error:
            'Password reset email delivery is not configured on the server. Ask your administrator to configure SMTP email delivery.',
        });
      }

      const userRes = await pool.query(
        'SELECT id, name, email, active FROM users WHERE email = $1',
        [email],
      );

      if (userRes.rowCount > 0 && userRes.rows[0].active) {
        const user = userRes.rows[0];
        const rawToken = crypto.randomBytes(16).toString('hex');
        const tokenHash = hashResetToken(rawToken);
        const expiresMinutes = 15;
        const expiresAt = new Date(Date.now() + expiresMinutes * 60 * 1000).toISOString();

        // Single-use invariant: invalidate all earlier unused tokens for this user
        await pool.query(
          'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
          [user.id],
        );
        await pool.query(
          `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
           VALUES ($1, $2, $3)`,
          [user.id, tokenHash, expiresAt],
        );

        const baseOrigin =
          String(process.env.APP_RESET_BASE_URL || '').trim() || `${req.protocol}://${req.get('host')}`;
        const resetUrl = `${baseOrigin}/api/auth/reset-password?token=${encodeURIComponent(rawToken)}`;
        await resetEmailSender({
          to: user.email,
          name: user.name,
          token: rawToken,
          resetUrl,
          expiresMinutes,
        });
      }

      res.json({
        sent: true,
        message: 'If an active account exists for this email address, a password reset link and token have been sent.',
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/auth/reset-password', (req, res) => {
    const token = String(req.query.token || '').trim();
    const safeToken = token.replace(/[^a-fA-F0-9]/g, '');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reset Password — Expense Tracker</title>
<style>body{font-family:system-ui,sans-serif;background:#F5F6FB;color:#211F3D;margin:0;padding:24px;display:flex;justify-content:center}.card{background:#fff;max-width:420px;width:100%;padding:24px;border-radius:16px;border:1px solid #E5E8F4;box-shadow:0 4px 16px rgba(37,32,88,.08)}h2{margin:0 0 8px;color:#5145C8}label{display:block;font-size:12px;font-weight:700;margin:14px 0 6px}input{width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:1px solid #DCE0EC;font-size:14px}button{margin-top:16px;width:100%;padding:12px;background:#5145C8;color:#fff;border:0;border-radius:10px;font-weight:700;font-size:15px;cursor:pointer}.msg{margin-top:14px;font-size:13px;font-weight:600}.code{background:#F4F3FF;padding:10px;border-radius:8px;font-family:monospace;word-break:break-all;font-size:13px;margin:8px 0}</style>
</head>
<body><div class="card"><h2>Reset Password</h2><p style="font-size:13px;color:#6E748B">Enter a new password (minimum 6 characters) or paste this token inside the Expense Tracker app.</p>
<div class="code">${safeToken || 'Missing token'}</div>
<a href="pulseexpense://reset-password?token=${safeToken}" style="display:inline-block;margin:6px 0 12px;color:#5145C8;font-weight:700;font-size:13px">Open in Expense Tracker App</a>
<form id="f"><label>New Password</label><input id="p" type="password" minlength="6" required placeholder="Minimum 6 characters"/><button type="submit">Update Password</button><div id="m" class="msg"></div></form>
<script>document.getElementById('f').onsubmit=async(e)=>{e.preventDefault();const m=document.getElementById('m');m.textContent='Updating...';const r=await fetch('/api/auth/reset-password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:'${safeToken}',newPassword:document.getElementById('p').value})});const j=await r.json();m.style.color=r.ok?'#14805C':'#C81E1E';m.textContent=j.message||j.error||'Done';};</script>
</div></body></html>`);
  });

  app.post('/api/auth/reset-password', async (req, res, next) => {
    try {
      const clientIp = req.ip || 'unknown';
      if (!checkResetRate(`reset:${clientIp}`)) {
        return res.status(429).json({ error: 'Too many reset attempts. Please try again later.' });
      }

      const token = String(req.body?.token || '').trim();
      const newPassword = String(req.body?.newPassword || '');

      if (!token || token.length < 16) {
        return res.status(400).json({ error: 'A valid reset token is required.' });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
      }

      const tokenHash = hashResetToken(token);
      const tokenRes = await pool.query(
        `SELECT id, user_id AS "userId", expires_at AS "expiresAt", used_at AS "usedAt"
         FROM password_reset_tokens
         WHERE token_hash = $1`,
        [tokenHash],
      );

      if (!tokenRes.rowCount) {
        return res.status(400).json({ error: 'Invalid or expired password reset token.' });
      }

      const record = tokenRes.rows[0];
      if (record.usedAt || new Date(record.expiresAt).getTime() <= Date.now()) {
        return res.status(400).json({ error: 'This password reset token has expired or already been used.' });
      }

      const passwordHash = hashPassword(newPassword);
      await pool.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
        passwordHash,
        record.userId,
      ]);
      // Invalidate all reset tokens for this user once consumed
      await pool.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [
        record.userId,
      ]);

      res.json({
        reset: true,
        message: 'Password updated successfully. You can now sign in with your new password.',
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/users', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const role = String(req.body?.role || 'employee').trim().toLowerCase();

      if (!name || name.length > 120) {
        return res.status(400).json({ error: 'Full name is required.' });
      }
      if (!EMAIL_REGEX.test(email) || email.length > 190) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Initial password must be at least 6 characters.' });
      }
      if (!USER_ROLES.has(role)) {
        return res.status(400).json({ error: 'Role must be admin, manager, employee, or customer.' });
      }

      const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
      if (existing.rowCount > 0) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const inserted = await pool.query(
        `INSERT INTO users (name, email, password_hash, role, active)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING id, name, email, role, active, created_at AS "createdAt"`,
        [name, email, hashPassword(password), role],
      );
      res.status(201).json(sanitizeUser(inserted.rows[0]));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/users', requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const result = await pool.query(
        'SELECT id, name, email, role, active, created_at AS "createdAt" FROM users ORDER BY created_at ASC, id ASC',
      );
      res.json(result.rows.map(sanitizeUser));
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/users/:id', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid user ID.' });

      const targetRes = await pool.query(
        'SELECT id, name, email, role, active, created_at AS "createdAt" FROM users WHERE id = $1',
        [id],
      );
      if (!targetRes.rowCount) return res.status(404).json({ error: 'User not found.' });
      const target = targetRes.rows[0];

      const nextRole = req.body?.role !== undefined ? String(req.body.role).trim().toLowerCase() : target.role;
      const nextActive = req.body?.active !== undefined ? Boolean(req.body.active) : target.active;

      if (!USER_ROLES.has(nextRole)) {
        return res.status(400).json({ error: 'Role must be admin, manager, employee, or customer.' });
      }

      if (target.role === 'admin' && target.active && (nextRole !== 'admin' || !nextActive)) {
        const activeAdmins = await pool.query(
          "SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin' AND active = TRUE",
        );
        if (activeAdmins.rows[0].count <= 1) {
          return res.status(400).json({ error: 'Cannot remove or deactivate the last active administrator.' });
        }
      }

      const updated = await pool.query(
        `UPDATE users SET role = $1, active = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING id, name, email, role, active, created_at AS "createdAt"`,
        [nextRole, nextActive, id],
      );
      res.json(sanitizeUser(updated.rows[0]));
    } catch (error) {
      next(error);
    }
  });

  async function handleDashboardRequest(req, res, next) {
    try {
      const filter = buildExpenseFilterWhere(req.query);
      if (filter.error) {
        return res.status(400).json({ error: filter.error });
      }

      const [filteredRes, optionsRes] = await Promise.all([
        pool.query(
          `SELECT ${selectFields} FROM expenses e LEFT JOIN users u ON u.id = e.created_by ${filter.whereSql} ORDER BY ${filter.orderBy}`,
          filter.values,
        ),
        pool.query(
          `SELECT DISTINCT
             e.project_name AS project,
             e.paid_by AS "paidBy",
             e.paid_by_consolidated AS "paidByConsolidated",
             e.vendor,
             e.category,
             e.payment_type AS "paymentType",
             TO_CHAR(e.expense_date, 'YYYY-MM') AS month,
             e.created_by AS "createdById",
             u.name AS "createdByName"
           FROM expenses e
           LEFT JOIN users u ON u.id = e.created_by
           WHERE e.archived_at IS NULL`,
        ),
      ]);

      const projectSet = new Set();
      const paidBySet = new Set();
      const consolidatedSet = new Set();
      const vendorSet = new Set();
      const categorySet = new Set();
      const paymentTypeSet = new Set();
      const monthSet = new Set();
      const createdByMap = new Map();

      for (const opt of optionsRes.rows) {
        if (opt.project) projectSet.add(opt.project);
        if (opt.paidBy) paidBySet.add(opt.paidBy);
        if (opt.paidByConsolidated) consolidatedSet.add(opt.paidByConsolidated);
        if (opt.vendor) vendorSet.add(opt.vendor);
        if (opt.category) categorySet.add(opt.category);
        if (opt.paymentType) paymentTypeSet.add(opt.paymentType);
        const mKey = opt.month || (opt.date ? String(opt.date).slice(0, 7) : '');
        if (/^\d{4}-\d{2}$/.test(mKey)) monthSet.add(mKey);
        if (opt.createdById && opt.createdByName) {
          createdByMap.set(String(opt.createdById), {
            id: opt.createdById,
            name: opt.createdByName,
          });
        }
      }

      const filterOptions = {
        projects: Array.from(projectSet).sort((a, b) => a.localeCompare(b)),
        paidByUsers: Array.from(paidBySet).sort((a, b) => a.localeCompare(b)),
        consolidatedUsers: Array.from(consolidatedSet).sort((a, b) => a.localeCompare(b)),
        createdByUsers: Array.from(createdByMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
        vendors: Array.from(vendorSet).sort((a, b) => a.localeCompare(b)),
        categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
        paymentTypes: Array.from(paymentTypeSet).sort((a, b) => a.localeCompare(b)),
        months: Array.from(monthSet).sort((a, b) => b.localeCompare(a)),
      };

      const payload = aggregateDashboard(filteredRes.rows, filterOptions, {
        trendGranularity: req.query.trendGranularity,
        startDate: filter.startDate,
        endDate: filter.endDate,
      });

      res.json(payload);
    } catch (error) {
      next(error);
    }
  }

  app.get('/api/expenses/dashboard', requireAuth, handleDashboardRequest);
  app.get('/api/dashboard', requireAuth, handleDashboardRequest);

  app.get('/api/expenses', requireAuth, async (req, res, next) => {
    try {
      const filter = buildExpenseFilterWhere(req.query);
      if (filter.error) {
        return res.status(400).json({ error: filter.error });
      }
      const sql = `SELECT ${selectFields} FROM expenses e LEFT JOIN users u ON u.id = e.created_by ${filter.whereSql} ORDER BY ${filter.orderBy}`;
      const result = await pool.query(sql, filter.values);
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/expenses/:id', requireAuth, async (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid expense ID.' });
      const result = await pool.query(
        `SELECT ${selectFields} FROM expenses e LEFT JOIN users u ON u.id = e.created_by WHERE e.id=$1`,
        [id],
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Expense not found.' });
      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/audit', requireAuth, async (req, res, next) => {
    try {
      const expenseId = req.query.expenseId ? parsePositiveId(req.query.expenseId) : null;
      if (req.query.expenseId && !expenseId) {
        return res.status(400).json({ error: 'Invalid expenseId filter.' });
      }
      const result = expenseId
        ? await pool.query(
            'SELECT id, expense_id AS "expenseId", actor_id AS "actorId", actor_name AS "actorName", action, snapshot, created_at AS "createdAt" FROM expense_audit_logs WHERE expense_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100',
            [expenseId],
          )
        : await pool.query(
            'SELECT id, expense_id AS "expenseId", actor_id AS "actorId", actor_name AS "actorName", action, snapshot, created_at AS "createdAt" FROM expense_audit_logs ORDER BY created_at DESC, id DESC LIMIT 100',
          );
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/upload', requireAuth, (req, res, next) => {
    upload.single('receipt')(req, res, async (error) => {
      if (error) {
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Receipt file must be 8 MB or smaller.' });
        }
        return next(error);
      }
      if (!req.file) return res.status(400).json({ error: 'Please select a receipt file.' });

      try {
        const receiptId = crypto.randomUUID();
        const mimeType = req.file.mimetype === 'image/jpg' ? 'image/jpeg' : req.file.mimetype;
        const safeFilename = path.basename(req.file.originalname || `receipt-${Date.now()}.jpg`);

        await pool.query(
          `INSERT INTO receipt_files (id, filename, mime_type, size_bytes, data, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [receiptId, safeFilename, mimeType, req.file.size, req.file.buffer, req.user.id],
        );

        const relativePath = `/api/receipts/${receiptId}`;
        res.status(201).json({
          id: receiptId,
          url: `${req.protocol}://${req.get('host')}${relativePath}`,
          path: relativePath,
          filename: safeFilename,
          size: req.file.size,
          mimeType,
        });
      } catch (dbErr) {
        next(dbErr);
      }
    });
  });

  app.post('/api/receipts/scan', requireAuth, (req, res, next) => {
    upload.single('receipt')(req, res, async (error) => {
      if (error) {
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Receipt image exceeds 8 MB maximum size.' });
        }
        return res.status(error.status || 400).json({ error: error.message });
      }
      if (!req.file) return res.status(400).json({ error: 'Please select a receipt image to scan.' });

      try {
        const mimeType = req.file.mimetype === 'image/jpg' ? 'image/jpeg' : req.file.mimetype;
        const extracted = await receiptScanner(req.file.buffer, mimeType, req.file.originalname);
        res.json({
          amount: extracted.amount ?? null,
          date: extracted.date ?? null,
          vendor: extracted.vendor ?? null,
          paymentType: extracted.paymentType ?? null,
          confidence: extracted.confidence || 'none',
          source: extracted.source || 'ocr',
          message: extracted.message || null,
        });
      } catch (scanErr) {
        next(scanErr);
      }
    });
  });

  app.get('/api/receipts/:id', requireAuth, async (req, res, next) => {
    try {
      const receiptId = String(req.params.id || '').trim();
      if (!UUID_REGEX.test(receiptId)) {
        return res.status(400).json({ error: 'Invalid receipt ID.' });
      }
      const result = await pool.query(
        'SELECT filename, mime_type AS "mimeType", size_bytes AS "sizeBytes", data FROM receipt_files WHERE id = $1',
        [receiptId],
      );
      if (!result.rowCount) {
        return res.status(404).json({ error: 'Receipt not found.' });
      }
      const row = result.rows[0];
      res.setHeader('Content-Type', row.mimeType);
      res.setHeader('Content-Length', String(row.sizeBytes));
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.setHeader('Content-Disposition', `inline; filename="${row.filename.replace(/"/g, '')}"`);
      res.send(row.data);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/expenses', requireAuth, async (req, res, next) => {
    try {
      const { errors, normalized } = validateExpense(req.body || {});
      if (errors.length) return res.status(400).json({ error: errors.join(' ') });
      const values = [
        normalized.project,
        normalized.amount,
        normalized.date,
        normalized.paymentType,
        normalized.category,
        normalized.description,
        normalized.paidBy,
        normalized.paidByConsolidated,
        normalized.paidFor,
        normalized.vendor,
        normalized.receipt,
        req.user.id,
      ];
      const inserted = await pool.query(
        `INSERT INTO expenses (
          project_name, amount, expense_date, payment_type, category,
          description, paid_by, paid_by_consolidated, paid_for, vendor, receipt_url, created_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        values,
      );
      const created = await pool.query(
        `SELECT ${selectFields} FROM expenses e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = $1`,
        [inserted.rows[0].id],
      );
      await recordAuditLog(created.rows[0].id, req.user, 'CREATE', created.rows[0]);
      const syncOutcome = await syncExpenseUpsert(created.rows[0], pool);
      const savedExpense = {
        ...created.rows[0],
        sheetsSyncStatus: syncOutcome.status || created.rows[0].sheetsSyncStatus || 'synced',
        sheetsSyncError: syncOutcome.error || '',
      };
      broadcastWorkspaceEvent('expense:created', {
        expense: savedExpense,
        actorId: req.user.id,
        actorName: req.user.name,
        timestamp: new Date().toISOString(),
      });
      res.status(201).json(savedExpense);
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/expenses/:id', requireAuth, async (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid expense ID.' });

      const existing = await pool.query('SELECT id, created_by FROM expenses WHERE id = $1', [id]);
      if (!existing.rowCount) return res.status(404).json({ error: 'Expense not found.' });

      const ownerId = existing.rows[0].created_by;
      const canModify = req.user.role === 'admin' || (ownerId !== null && String(ownerId) === String(req.user.id));
      if (!canModify) {
        return res.status(403).json({ error: 'Only an administrator or the creator of this expense can edit it.' });
      }

      const { errors, normalized } = validateExpense(req.body || {});
      if (errors.length) return res.status(400).json({ error: errors.join(' ') });
      const values = [
        normalized.project,
        normalized.amount,
        normalized.date,
        normalized.paymentType,
        normalized.category,
        normalized.description,
        normalized.paidBy,
        normalized.paidByConsolidated,
        normalized.paidFor,
        normalized.vendor,
        normalized.receipt,
        id,
      ];
      await pool.query(
        `UPDATE expenses SET project_name=$1, amount=$2, expense_date=$3, payment_type=$4, category=$5,
         description=$6, paid_by=$7, paid_by_consolidated=$8, paid_for=$9, vendor=$10, receipt_url=$11, updated_at=NOW()
         WHERE id=$12`,
        values,
      );
      const updated = await pool.query(
        `SELECT ${selectFields} FROM expenses e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = $1`,
        [id],
      );
      await recordAuditLog(id, req.user, 'UPDATE', updated.rows[0]);
      const syncOutcome = await syncExpenseUpsert(updated.rows[0], pool);
      const savedExpense = {
        ...updated.rows[0],
        sheetsSyncStatus: syncOutcome.status || updated.rows[0].sheetsSyncStatus || 'synced',
        sheetsSyncError: syncOutcome.error || '',
      };
      broadcastWorkspaceEvent('expense:updated', {
        expense: savedExpense,
        actorId: req.user.id,
        actorName: req.user.name,
        timestamp: new Date().toISOString(),
      });
      res.json(savedExpense);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/expenses/:id/archive', requireAuth, async (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid expense ID.' });

      const existing = await pool.query(
        `SELECT ${selectFields} FROM expenses e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = $1`,
        [id],
      );
      if (!existing.rowCount) return res.status(404).json({ error: 'Expense not found.' });

      const row = existing.rows[0];
      const canModify =
        req.user.role === 'admin' || (row.createdById !== null && String(row.createdById) === String(req.user.id));
      if (!canModify) {
        return res.status(403).json({ error: 'Only an administrator or the creator of this expense can archive it.' });
      }

      await pool.query(
        'UPDATE expenses SET archived_at = NOW(), archived_by = $1, updated_at = NOW() WHERE id = $2',
        [req.user.id, id],
      );
      await recordAuditLog(id, req.user, 'ARCHIVE', row);
      const syncOutcome = await syncExpenseDelete(id, pool);
      broadcastWorkspaceEvent('expense:archived', {
        id: row.id,
        actorId: req.user.id,
        actorName: req.user.name,
        timestamp: new Date().toISOString(),
      });
      res.json({ archived: true, id: row.id, sheetsSyncStatus: syncOutcome.status || 'synced' });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/expenses/:id', requireAuth, async (req, res, next) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid expense ID.' });

      const existing = await pool.query(
        `SELECT ${selectFields} FROM expenses e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = $1`,
        [id],
      );
      if (!existing.rowCount) return res.status(404).json({ error: 'Expense not found.' });

      const row = existing.rows[0];
      const ownerId = row.createdById;
      const canModify = req.user.role === 'admin' || (ownerId !== null && String(ownerId) === String(req.user.id));
      if (!canModify) {
        return res.status(403).json({ error: 'Only an administrator or the creator of this expense can delete it.' });
      }

      await recordAuditLog(id, req.user, 'DELETE', row);
      const result = await pool.query('DELETE FROM expenses WHERE id=$1 RETURNING id', [id]);
      const syncOutcome = await syncExpenseDelete(result.rows[0].id, pool);
      broadcastWorkspaceEvent('expense:deleted', {
        id: result.rows[0].id,
        actorId: req.user.id,
        actorName: req.user.name,
        timestamp: new Date().toISOString(),
      });
      res.json({ deleted: true, id: result.rows[0].id, sheetsSyncStatus: syncOutcome.status || 'synced' });
    } catch (error) {
      next(error);
    }
  });

  app.use((error, _req, res, _next) => {
    if (process.env.NODE_ENV !== 'test') {
      console.error(error);
    }
    const status = error.status || (error instanceof multer.MulterError ? 400 : 500);
    res.status(status).json({ error: error.message || 'Unexpected server error.' });
  });

  return app;
}

async function start() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: String(process.env.PGSSL).toLowerCase() === 'true' ? { rejectUnauthorized: false } : undefined,
  });
  const PORT = Number(process.env.PORT || 4000);
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  const app = createApp(pool);
  const httpServer = http.createServer(app);
  app.attachSocket(httpServer);

  // Automatic background retry for queued Google Sheets operations
  setInterval(() => {
    processPendingSheetsQueue(pool).catch(() => {});
  }, 60000).unref();

  httpServer.listen(PORT, '0.0.0.0', () => console.log(`Expense Tracker API + Socket.IO running on port ${PORT}`));
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Could not start API. Check DATABASE_URL and PostgreSQL status.', error);
    process.exit(1);
  });
}

module.exports = {
  createApp,
  validateExpense,
  isValidCalendarDate,
  isValidReceiptReference,
  buildExpenseFilterWhere,
  normalizePaymentType,
  normalizeCategory,
  hashPassword,
  verifyPassword,
  signJwt,
  verifyJwt,
  PAYMENT_TYPES,
  CATEGORIES,
};
