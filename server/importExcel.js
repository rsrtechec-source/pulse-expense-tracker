require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');
const { Pool } = require('pg');

const DEFAULT_CANDIDATES = [
  path.resolve(__dirname, 'expense tracker - RSS.xlsx'),
  path.resolve(__dirname, '..', 'expense tracker - RSS.xlsx'),
  path.resolve(__dirname, '..', '..', 'expense tracker - RSS.xlsx'),
];

/**
 * Convert an Excel serial date number, Date object, or string (YYYY-MM-DD / DD-MM-YYYY / DD/MM/YYYY)
 * into a strict YYYY-MM-DD calendar string.
 */
function parseExcelDate(raw) {
  if (raw === null || raw === undefined || raw === '') return null;

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const utcDays = Math.floor(raw - 25569);
    const utcDate = new Date(utcDays * 86400 * 1000);
    if (Number.isNaN(utcDate.getTime())) return null;
    return utcDate.toISOString().slice(0, 10);
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const str = String(raw).trim();
  if (!str) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return null;
}

function parseAmount(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : NaN;
  }
  const cleaned = String(raw || '').replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : NaN;
}

function normalizeHeaderKey(key) {
  return String(key || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function pickField(normalizedRow, candidates) {
  for (const candidate of candidates) {
    const val = normalizedRow[normalizeHeaderKey(candidate)];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return '';
}

function normalizePaymentMode(raw) {
  const val = String(raw || '').trim();
  if (!val) return 'Other';
  const lower = val.toLowerCase();
  if (lower === 'upi') return 'UPI';
  if (lower === 'cash') return 'CASH';
  if (lower === 'card') return 'Card';
  if (lower === 'credit card') return 'Credit Card';
  if (lower === 'debit card') return 'Debit Card';
  if (lower === 'bank transfer' || lower === 'neft' || lower === 'rtgs' || lower === 'imps') return 'Bank Transfer';
  if (lower === 'cheque' || lower === 'check') return 'Cheque';
  return val;
}

function parseExpensesWorkbook(filePath) {
  const workbook = XLSX.readFile(filePath, { cellDates: false });
  const sheetName = workbook.SheetNames.find((n) => n.trim().toLowerCase() === 'expenses');
  if (!sheetName) {
    throw new Error(`Sheet "Expenses" not found in ${filePath}. Found: ${workbook.SheetNames.join(', ')}`);
  }

  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: true });
  const validRows = [];
  const skippedRows = [];

  rawRows.forEach((rawRow, idx) => {
    const norm = {};
    for (const [k, v] of Object.entries(rawRow)) {
      norm[normalizeHeaderKey(k)] = v;
    }

    const rawDate = pickField(norm, ['Date Posted on WA', 'Expense Date', 'Date']);
    const date = parseExcelDate(rawDate);
    const amount = parseAmount(pickField(norm, ['Amount', 'Expense Amount']));
    const project = String(pickField(norm, ['Site name', 'Project Name', 'Project']) || '').trim();
    const paidBy = String(pickField(norm, ['Paid By', 'Username']) || '').trim();
    const paidByConsolidated = String(
      pickField(norm, ['Paid by (Conslidated)', 'Paid by (Consolidated)', 'Consolidated Paid By']) || '',
    ).trim();
    const vendor = String(pickField(norm, ['Vendor / Payee', 'Vendor', 'Payee']) || '').trim();
    const description = String(pickField(norm, ['Expense Details', 'Description', 'Details']) || '').trim();
    const category = String(pickField(norm, ['Category', 'Expense Category']) || 'Other').trim() || 'Other';
    const paymentType = normalizePaymentMode(pickField(norm, ['Payment Mode', 'Payment Type']));

    if (!date || !Number.isFinite(amount) || amount <= 0 || !project || !paidBy) {
      skippedRows.push({
        excelRow: idx + 2,
        reason: 'Missing valid date, positive amount, site/project name, or Paid By',
      });
      return;
    }

    validRows.push({
      project,
      amount,
      date,
      paymentType,
      category,
      description,
      paidBy,
      paidByConsolidated,
      paidFor: vendor || project,
      vendor,
      receipt: null,
    });
  });

  return { sheetName, totalRawRows: rawRows.length, validRows, skippedRows };
}

async function importWorkbookToDatabase(filePath, options = {}) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Excel workbook not found at: ${filePath}`);
  }

  const parsed = parseExpensesWorkbook(filePath);
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: String(process.env.PGSSL).toLowerCase() === 'true' ? { rejectUnauthorized: false } : undefined,
  });

  try {
    const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await pool.query(schema);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (options.replace) {
        await client.query('DELETE FROM expenses');
      }

      for (const row of parsed.validRows) {
        await client.query(
          `INSERT INTO expenses (
            project_name, amount, expense_date, payment_type, category,
            description, paid_by, paid_by_consolidated, paid_for, vendor, receipt_url
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            row.project,
            row.amount,
            row.date,
            row.paymentType,
            row.category,
            row.description,
            row.paidBy,
            row.paidByConsolidated,
            row.paidFor,
            row.vendor,
            row.receipt,
          ],
        );
      }

      await client.query(
        `INSERT INTO expense_audit_logs (expense_id, actor_name, action, snapshot)
         VALUES (NULL, 'Excel Importer', 'IMPORT_EXCEL', $1::jsonb)`,
        [
          JSON.stringify({
            file: path.basename(filePath),
            importedCount: parsed.validRows.length,
            skippedCount: parsed.skippedRows.length,
            replace: Boolean(options.replace),
          }),
        ],
      );

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    return parsed;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const replace = args.includes('--replace');
  const fileArg = args.find((a) => !a.startsWith('--'));
  const resolved = fileArg
    ? path.resolve(fileArg)
    : DEFAULT_CANDIDATES.find((candidate) => fs.existsSync(candidate));

  if (!resolved) {
    console.error(
      'Could not find "expense tracker - RSS.xlsx". Pass the file path explicitly:\n' +
        '  npm run import-excel -- "C:\\path\\to\\expense tracker - RSS.xlsx" [--replace]',
    );
    process.exit(1);
  }

  importWorkbookToDatabase(resolved, { replace })
    .then((res) => {
      const total = res.validRows.reduce((s, r) => s + r.amount, 0);
      console.log(
        `Imported ${res.validRows.length} rows from "${res.sheetName}" (skipped ${res.skippedRows.length}). Total: ₹${total.toFixed(2)}`,
      );
    })
    .catch((err) => {
      console.error('Excel import failed:', err.message);
      process.exit(1);
    });
}

module.exports = {
  parseExcelDate,
  parseAmount,
  normalizePaymentMode,
  parseExpensesWorkbook,
  importWorkbookToDatabase,
};
