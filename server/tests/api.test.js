const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const XLSX = require('xlsx');

process.env.NODE_ENV = 'test';
process.env.GOOGLE_SHEETS_WEBHOOK_URL = '';

const {
  createApp,
  validateExpense,
  isValidCalendarDate,
  isValidReceiptReference,
  hashPassword,
  verifyPassword,
} = require('../server');
const { parseExcelDate, parseAmount, parseExpensesWorkbook } = require('../importExcel');
const { parseReceiptText } = require('../receiptOcr');

function createMockPool() {
  let nextUserId = 1;
  let nextExpenseId = 1;
  let nextAuditId = 1;
  const users = [];
  const expenses = [];
  const auditLogs = [];
  const receipts = new Map();

  const attachCreator = (row) => {
    const creator = users.find((u) => String(u.id) === String(row.createdById));
    return {
      ...row,
      createdByName: creator ? creator.name : null,
      createdByEmail: creator ? creator.email : null,
    };
  };

  const applyFilterConditions = (sql, params) => {
    let list = expenses.map(attachCreator);
    if (sql.includes('e.archived_at IS NULL')) {
      list = list.filter((r) => !r.archivedAt);
    }

    const extractParam = (pattern) => {
      const m = sql.match(pattern);
      return m ? params[Number(m[1]) - 1] : undefined;
    };

    const project = extractParam(/e\.project_name = \$(\d+)/);
    if (project !== undefined) list = list.filter((r) => r.project === project);

    const paidBy = extractParam(/e\.paid_by = \$(\d+)/);
    if (paidBy !== undefined) list = list.filter((r) => r.paidBy === paidBy);

    const consolidated = extractParam(/e\.paid_by_consolidated = \$(\d+)/);
    if (consolidated !== undefined) list = list.filter((r) => r.paidByConsolidated === consolidated);

    const createdBy = extractParam(/e\.created_by = \$(\d+)/);
    if (createdBy !== undefined) list = list.filter((r) => String(r.createdById) === String(createdBy));

    const category = extractParam(/e\.category = \$(\d+)/);
    if (category !== undefined) list = list.filter((r) => r.category === category);

    const paymentType = extractParam(/e\.payment_type = \$(\d+)/);
    if (paymentType !== undefined) list = list.filter((r) => r.paymentType === paymentType);

    const vendor = extractParam(/e\.vendor = \$(\d+)/);
    if (vendor !== undefined) list = list.filter((r) => r.vendor === vendor);

    const startDate = extractParam(/e\.expense_date >= \$(\d+)::date/);
    if (startDate !== undefined) list = list.filter((r) => r.date >= startDate);

    const endDate = extractParam(/e\.expense_date <= \$(\d+)::date/);
    if (endDate !== undefined) list = list.filter((r) => r.date <= endDate);

    const ilikeMatch = sql.match(/e\.project_name ILIKE \$(\d+)/);
    if (ilikeMatch) {
      const rawLike = String(params[Number(ilikeMatch[1]) - 1] || '').replace(/%/g, '').toLowerCase();
      list = list.filter((r) =>
        [
          r.project,
          r.description,
          r.paidBy,
          r.paidByConsolidated,
          r.paidFor,
          r.vendor,
          r.category,
          r.paymentType,
          r.createdByName || '',
        ]
          .join(' ')
          .toLowerCase()
          .includes(rawLike),
      );
    }

    if (sql.includes('ORDER BY e.expense_date ASC')) {
      list.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    } else if (sql.includes('ORDER BY e.amount DESC')) {
      list.sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date));
    } else if (sql.includes('ORDER BY e.amount ASC')) {
      list.sort((a, b) => a.amount - b.amount || b.date.localeCompare(a.date));
    } else {
      list.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    }
    return list;
  };

  const query = async (sql, params = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized === 'SELECT 1') {
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id FROM users WHERE email = $1')) {
      const found = users.filter((u) => u.email === params[0]);
      return { rows: found.map((u) => ({ id: u.id })), rowCount: found.length };
    }

    if (normalized === 'SELECT COUNT(*)::int AS count FROM users') {
      return { rows: [{ count: users.length }], rowCount: 1 };
    }

    if (normalized === "SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin' AND active = TRUE") {
      const count = users.filter((u) => u.role === 'admin' && u.active).length;
      return { rows: [{ count }], rowCount: 1 };
    }

    if (normalized.startsWith('INSERT INTO users')) {
      const [name, email, password_hash, role] = params;
      const user = {
        id: nextUserId++,
        name,
        email,
        password_hash,
        role,
        active: true,
        createdAt: new Date().toISOString(),
      };
      users.push(user);
      return { rows: [user], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT id, name, email, password_hash, role, active')) {
      const found = users.filter((u) => u.email === params[0]);
      return { rows: found, rowCount: found.length };
    }

    if (normalized.startsWith('SELECT id, name, email, role, active, created_at AS "createdAt" FROM users WHERE id = $1')) {
      const found = users.filter((u) => String(u.id) === String(params[0]));
      return { rows: found, rowCount: found.length };
    }

    if (normalized.startsWith('SELECT id, name, email, role, active, created_at AS "createdAt" FROM users ORDER BY')) {
      return { rows: [...users], rowCount: users.length };
    }

    if (normalized.startsWith('UPDATE users SET role = $1, active = $2')) {
      const [role, active, id] = params;
      const user = users.find((u) => String(u.id) === String(id));
      if (!user) return { rows: [], rowCount: 0 };
      user.role = role;
      user.active = active;
      return { rows: [user], rowCount: 1 };
    }

    if (normalized.startsWith('INSERT INTO receipt_files')) {
      const [id, filename, mimeType, sizeBytes, data, uploadedBy] = params;
      receipts.set(id, { id, filename, mimeType, sizeBytes, data, uploadedBy });
      return { rows: [], rowCount: 1 };
    }

    if (normalized.startsWith('SELECT filename, mime_type AS "mimeType", size_bytes AS "sizeBytes", data FROM receipt_files')) {
      const item = receipts.get(params[0]);
      return { rows: item ? [item] : [], rowCount: item ? 1 : 0 };
    }

    if (normalized.startsWith('INSERT INTO expense_audit_logs')) {
      const [expenseId, actorId, actorName, action, snapshotStr] = params;
      auditLogs.unshift({
        id: nextAuditId++,
        expenseId,
        actorId,
        actorName,
        action,
        snapshot: JSON.parse(snapshotStr || '{}'),
        createdAt: new Date().toISOString(),
      });
      return { rows: [], rowCount: 1 };
    }

    if (normalized.includes('FROM expense_audit_logs')) {
      const filtered = params.length
        ? auditLogs.filter((l) => String(l.expenseId) === String(params[0]))
        : auditLogs;
      return { rows: filtered, rowCount: filtered.length };
    }

    if (normalized.startsWith('INSERT INTO expenses')) {
      const [
        project,
        amount,
        date,
        paymentType,
        category,
        description,
        paidBy,
        paidByConsolidated,
        paidFor,
        vendor,
        receipt,
        createdById,
      ] = params;
      const now = new Date().toISOString();
      const record = {
        id: nextExpenseId++,
        project,
        amount: Number(amount),
        date,
        paymentType,
        category,
        description,
        paidBy,
        paidByConsolidated: paidByConsolidated || '',
        paidFor,
        vendor: vendor || '',
        receipt,
        createdById,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      expenses.push(record);
      return { rows: [{ id: record.id }], rowCount: 1 };
    }

    if (normalized === 'SELECT id, created_by FROM expenses WHERE id = $1') {
      const found = expenses.filter((r) => String(r.id) === String(params[0]));
      return {
        rows: found.map((r) => ({ id: r.id, created_by: r.createdById })),
        rowCount: found.length,
      };
    }

    if (normalized.startsWith('UPDATE expenses SET archived_at = NOW()')) {
      const [, id] = params;
      const idx = expenses.findIndex((r) => String(r.id) === String(id));
      if (idx === -1) return { rows: [], rowCount: 0 };
      expenses[idx].archivedAt = new Date().toISOString();
      return { rows: [], rowCount: 1 };
    }

    if (normalized.startsWith('UPDATE expenses SET')) {
      const [
        project,
        amount,
        date,
        paymentType,
        category,
        description,
        paidBy,
        paidByConsolidated,
        paidFor,
        vendor,
        receipt,
        id,
      ] = params;
      const idx = expenses.findIndex((r) => String(r.id) === String(id));
      if (idx === -1) return { rows: [], rowCount: 0 };
      expenses[idx] = {
        ...expenses[idx],
        project,
        amount: Number(amount),
        date,
        paymentType,
        category,
        description,
        paidBy,
        paidByConsolidated: paidByConsolidated || '',
        paidFor,
        vendor: vendor || '',
        receipt,
        updatedAt: new Date().toISOString(),
      };
      return { rows: [], rowCount: 1 };
    }

    if (normalized.startsWith('DELETE FROM expenses WHERE id=$1')) {
      const idx = expenses.findIndex((r) => String(r.id) === String(params[0]));
      if (idx === -1) return { rows: [], rowCount: 0 };
      const [removed] = expenses.splice(idx, 1);
      return { rows: [{ id: removed.id }], rowCount: 1 };
    }

    if (normalized.includes('WHERE e.id = $1') || normalized.includes('WHERE e.id=$1')) {
      const found = expenses.filter((r) => String(r.id) === String(params[0])).map(attachCreator);
      return { rows: found, rowCount: found.length };
    }

    if (normalized.startsWith('SELECT DISTINCT')) {
      const active = expenses.filter((r) => !r.archivedAt).map(attachCreator);
      return { rows: active, rowCount: active.length };
    }

    if (normalized.startsWith('SELECT') && normalized.includes('FROM expenses e')) {
      const list = applyFilterConditions(normalized, params);
      return { rows: list, rowCount: list.length };
    }

    throw new Error(`Unhandled mock query: ${normalized}`);
  };

  return { query };
}

test('Excel date, amount, and Expenses sheet parser convert records accurately without pivot discrepancies', (t) => {
  assert.equal(parseExcelDate(46235), '2026-08-01');
  assert.equal(parseExcelDate('31-08-2026'), '2026-08-31');
  assert.equal(parseAmount('₹1,50,000.00'), 150000);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-xlsx-'));
  const xlsxPath = path.join(tmpDir, 'test-expense.xlsx');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const wb = XLSX.utils.book_new();
  const pivotSheet = XLSX.utils.json_to_sheet([{ Site: 'J403', Total: '#REF!' }]);
  const expensesSheet = XLSX.utils.json_to_sheet([
    {
      'Date Posted on WA': 46235,
      Month: 'Aug-2026',
      'Paid By': 'Punit',
      'Paid by (Conslidated)': 'Punit Team',
      'Vendor / Payee': 'Shree Hardware',
      'Expense Details': 'Plywood sheets',
      'Site name': 'J403',
      Category: 'Materials/Labour',
      Amount: '₹15,000.00',
      'Payment Mode': 'UPI',
    },
    {
      'Date Posted on WA': '31-08-2026',
      Month: 'Aug-2026',
      'Paid By': 'Raju',
      'Paid by (Conslidated)': 'Raju Team',
      'Vendor / Payee': 'Local Transport',
      'Expense Details': 'Delivery van',
      'Site name': 'J403',
      Category: 'Transport',
      Amount: 1200,
      'Payment Mode': 'Cash',
    },
  ]);

  XLSX.utils.book_append_sheet(wb, pivotSheet, 'PIVOT- Expenses');
  XLSX.utils.book_append_sheet(wb, expensesSheet, 'Expenses');
  XLSX.writeFile(wb, xlsxPath);

  const parsed = parseExpensesWorkbook(xlsxPath);
  assert.equal(parsed.validRows.length, 2);
  assert.equal(parsed.validRows[0].date, '2026-08-01');
  assert.equal(parsed.validRows[0].project, 'J403');
  assert.equal(parsed.validRows[0].paidBy, 'Punit');
  assert.equal(parsed.validRows[0].paidByConsolidated, 'Punit Team');
  assert.equal(parsed.validRows[0].vendor, 'Shree Hardware');
  assert.equal(parsed.validRows[0].amount, 15000);
  assert.equal(parsed.validRows[1].paymentType, 'CASH');
});

test('validators and password hashing behave securely', () => {
  assert.equal(isValidCalendarDate('2026-02-28'), true);
  assert.equal(isValidCalendarDate('2026-02-30'), false);
  assert.equal(isValidReceiptReference('/api/receipts/550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidReceiptReference('file:///data/user/0/cache/img.jpg'), false);

  const hash = hashPassword('StrongPass123');
  assert.equal(verifyPassword('StrongPass123', hash), true);
  assert.equal(verifyPassword('WrongPass', hash), false);

  const bad = validateExpense({
    project: '   ',
    amount: -10,
    date: '2026-02-30',
    paymentType: '',
    paidBy: '',
    paidFor: '',
    receipt: 'file:///tmp/photo.jpg',
  });
  assert.ok(bad.errors.length >= 6);
});

test('dynamic dashboard filtering, RBAC, archive/audit, and receipt upload work end-to-end', async (t) => {
  const pool = createMockPool();
  const app = createApp(pool, { jwtSecret: 'test-jwt-secret-key' });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());

  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api`;

  // Register admin + employee
  const adminRes = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Harish Admin', email: 'harish@rsr.com', password: 'password123' }),
  });
  const adminSession = await adminRes.json();
  assert.equal(adminSession.user.role, 'admin');

  const empRes = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Meera Employee', email: 'meera@rsr.com', password: 'password123' }),
  });
  const empSession = await empRes.json();
  assert.equal(empSession.user.role, 'employee');

  // Create multi-project, multi-user, multi-date expenses
  const fixtures = [
    {
      project: 'J403',
      amount: 10000,
      date: '2026-08-05',
      paymentType: 'UPI',
      category: 'Materials/Labour',
      paidBy: 'Punit',
      paidByConsolidated: 'Punit Consolidated',
      paidFor: 'J403 Flooring',
      vendor: 'Apex Tiles',
      description: 'Tile purchase',
    },
    {
      project: 'J403',
      amount: 5000,
      date: '2026-09-02',
      paymentType: 'CASH',
      category: 'Transport',
      paidBy: 'Punit',
      paidByConsolidated: 'Punit Consolidated',
      paidFor: 'J403 Delivery',
      vendor: 'Fast Cargo',
      description: 'September delivery',
    },
    {
      project: 'HQ-101',
      amount: 2500,
      date: '2026-08-15',
      paymentType: 'Card',
      category: 'Office Supplies',
      paidBy: 'Raju',
      paidByConsolidated: 'Raju Consolidated',
      paidFor: 'HQ Printer',
      vendor: 'OfficeMart',
      description: 'Toner',
    },
  ];

  const createdIds = [];
  for (const item of fixtures) {
    const res = await fetch(`${base}/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify(item),
    });
    assert.equal(res.status, 201);
    const created = await res.json();
    createdIds.push(created.id);
  }

  // Unfiltered dashboard
  const allDashRes = await fetch(`${base}/expenses/dashboard`, {
    headers: { Authorization: `Bearer ${empSession.token}` },
  });
  assert.equal(allDashRes.status, 200);
  const allDash = await allDashRes.json();
  assert.equal(allDash.kpis.totalExpenses, 17500);
  assert.equal(allDash.kpis.transactionCount, 3);
  assert.equal(allDash.kpis.projectCount, 2);
  assert.equal(allDash.kpis.highestExpense, 10000);
  assert.deepEqual(allDash.filterOptions.projects, ['HQ-101', 'J403']);
  assert.deepEqual(allDash.filterOptions.paidByUsers, ['Punit', 'Raju']);
  assert.deepEqual(allDash.filterOptions.vendors, ['Apex Tiles', 'Fast Cargo', 'OfficeMart']);
  assert.deepEqual(allDash.filterOptions.months, ['2026-09', '2026-08']);

  // Combined AND filter: Vendor + Category + PaymentType
  const vendorRes = await fetch(
    `${base}/expenses/dashboard?vendor=Fast%20Cargo&category=Transport&paymentType=CASH`,
    { headers: { Authorization: `Bearer ${empSession.token}` } },
  );
  assert.equal(vendorRes.status, 200);
  const vendorDash = await vendorRes.json();
  assert.equal(vendorDash.kpis.totalExpenses, 5000);
  assert.equal(vendorDash.kpis.transactionCount, 1);

  // Combined AND filter: Project=J403, Username=Punit, 2026-08-01 to 2026-08-31
  const filteredRes = await fetch(
    `${base}/expenses/dashboard?projectName=J403&username=Punit&startDate=2026-08-01&endDate=2026-08-31`,
    { headers: { Authorization: `Bearer ${empSession.token}` } },
  );
  assert.equal(filteredRes.status, 200);
  const filteredDash = await filteredRes.json();
  assert.equal(filteredDash.kpis.totalExpenses, 10000);
  assert.equal(filteredDash.kpis.transactionCount, 1);
  assert.equal(filteredDash.byProject[0].project, 'J403');
  assert.equal(filteredDash.byUser[0].username, 'Punit');
  assert.equal(filteredDash.recentTransactions[0].vendor, 'Apex Tiles');

  // Invalid date range rejected with 400
  const badRangeRes = await fetch(`${base}/expenses/dashboard?startDate=2026-09-01&endDate=2026-08-01`, {
    headers: { Authorization: `Bearer ${empSession.token}` },
  });
  assert.equal(badRangeRes.status, 400);

  // Archive an expense and verify dashboard recalculates + audit log preserves snapshot
  const archiveRes = await fetch(`${base}/expenses/${createdIds[2]}/archive`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminSession.token}` },
  });
  assert.equal(archiveRes.status, 200);

  const afterArchiveRes = await fetch(`${base}/expenses/dashboard`, {
    headers: { Authorization: `Bearer ${adminSession.token}` },
  });
  const afterArchive = await afterArchiveRes.json();
  assert.equal(afterArchive.kpis.totalExpenses, 15000);
  assert.equal(afterArchive.kpis.transactionCount, 2);

  const auditRes = await fetch(`${base}/audit?expenseId=${createdIds[2]}`, {
    headers: { Authorization: `Bearer ${adminSession.token}` },
  });
  assert.equal(auditRes.status, 200);
  const audits = await auditRes.json();
  assert.equal(audits[0].action, 'ARCHIVE');
});

test('Google Sheets webhook receives upsert, sync_all, and delete payloads when configured', async (t) => {
  const express = require('express');
  const events = [];
  const hookApp = express();
  hookApp.use(express.json());
  hookApp.post('/', (req, res) => {
    events.push(req.body);
    res.json({ ok: true });
  });
  const hookServer = await new Promise((resolve) => {
    const s = hookApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  process.env.GOOGLE_SHEETS_WEBHOOK_URL = `http://127.0.0.1:${hookServer.address().port}/`;
  const pool = createMockPool();
  const app = createApp(pool, { jwtSecret: 'test-jwt-secret-key' });
  const apiServer = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => {
    process.env.GOOGLE_SHEETS_WEBHOOK_URL = '';
    apiServer.close();
    hookServer.close();
  });

  const base = `http://127.0.0.1:${apiServer.address().port}/api`;
  const regRes = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Admin', email: 'a@rsr.com', password: 'password123' }),
  });
  const { token } = await regRes.json();
  const createRes = await fetch(`${base}/expenses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      project: 'J403',
      amount: 750,
      date: '2026-08-10',
      paymentType: 'UPI',
      category: 'Materials/Labour',
      paidBy: 'Punit',
      paidByConsolidated: 'Punit',
      paidFor: 'Hardware',
      vendor: 'ABC Hardware',
    }),
  });
  const created = await createRes.json();
  assert.equal(events[0].action, 'upsert');
  assert.equal(events[0].expense.project, 'J403');
  assert.equal(events[0].expense.paidByConsolidated, 'Punit');
  assert.equal(events[0].expense.vendor, 'ABC Hardware');
  await fetch(`${base}/sheets/sync`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  assert.equal(events[1].action, 'sync_all');
  await fetch(`${base}/expenses/${created.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
  assert.equal(events[2].action, 'delete');
});

test('receipt OCR parser extracts INR totals, dates, vendors, payment types, and scan endpoint works', async (t) => {
  const billSample = `
    SRI LAKSHMI HARDWARE
    GSTIN: 29ABCDE1234F1Z5
    Date: 18-08-2026
    Cement Bags 10 x 400.00 = 4000.00
    Sub Total: Rs. 4,000.00
    CGST 9%: 360.00
    SGST 9%: 360.00
    Grand Total: ₹4,720.00
    Paid via UPI Ref 9876543210
  `;
  const parsed = parseReceiptText(billSample);
  assert.equal(parsed.amount, 4720);
  assert.equal(parsed.date, '2026-08-18');
  assert.equal(parsed.vendor, 'SRI LAKSHMI HARDWARE');
  assert.equal(parsed.paymentType, 'UPI');
  assert.equal(parsed.confidence, 'high');

  const pool = createMockPool();
  const app = createApp(pool, {
    jwtSecret: 'test-jwt-secret-key',
    extractReceiptDetails: async () => ({
      amount: 4720,
      date: '2026-08-18',
      vendor: 'SRI LAKSHMI HARDWARE',
      paymentType: 'UPI',
      confidence: 'high',
      source: 'mock-ocr',
    }),
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());

  const base = `http://127.0.0.1:${server.address().port}/api`;
  const regRes = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Scanner Admin', email: 'scan@rsr.com', password: 'password123' }),
  });
  const { token } = await regRes.json();

  const form = new FormData();
  form.append('receipt', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])], { type: 'image/jpeg' }), 'bill.jpg');
  const scanRes = await fetch(`${base}/receipts/scan`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  assert.equal(scanRes.status, 200);
  const scanData = await scanRes.json();
  assert.equal(scanData.amount, 4720);
  assert.equal(scanData.vendor, 'SRI LAKSHMI HARDWARE');
  assert.equal(scanData.paymentType, 'UPI');
});
