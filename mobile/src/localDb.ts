import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';
import { isValidDateString } from './constants';
import type { Expense, ExpenseInput } from './types';

const WEB_STORAGE_KEY = 'pulse_local_expenses_v1';
const DB_NAME = 'pulse_expenses.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

type RawSqliteExpense = {
  id: number;
  project_name: string;
  amount: number;
  expense_date: string;
  payment_type: string;
  category: string;
  description: string;
  paid_by: string;
  paid_by_consolidated?: string | null;
  paid_for: string;
  vendor?: string | null;
  receipt_url: string | null;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
};

function mapRow(row: RawSqliteExpense): Expense {
  return {
    id: row.id,
    project: row.project_name,
    amount: Number(row.amount),
    date: row.expense_date,
    paymentType: row.payment_type,
    category: row.category,
    description: row.description || '',
    paidBy: row.paid_by,
    paidByConsolidated: row.paid_by_consolidated || '',
    paidFor: row.paid_for,
    vendor: row.vendor || '',
    receipt: row.receipt_url || null,
    archivedAt: row.archived_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateInput(input: ExpenseInput): ExpenseInput {
  const project = String(input.project || '').trim();
  const amount = Math.round(Number(input.amount) * 100) / 100;
  const date = String(input.date || '').trim();
  const paymentType = String(input.paymentType || 'Other').trim() || 'Other';
  const category = String(input.category || 'Other').trim() || 'Other';
  const paidBy = String(input.paidBy || '').trim();
  const paidByConsolidated = String(input.paidByConsolidated || '').trim();
  const vendor = String(input.vendor || '').trim();
  const paidFor = String(input.paidFor || vendor || '').trim();
  const description = String(input.description || '').trim();
  const receipt = input.receipt ? String(input.receipt).trim() : null;

  if (!project) throw new Error('Project name is required.');
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Amount must be greater than zero.');
  if (!isValidDateString(date)) throw new Error('Expense date must be a valid calendar date.');
  if (!paidBy) throw new Error('Paid By is required.');
  if (!paidFor) throw new Error('Paid For is required.');

  return {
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
  };
}

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS expenses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_name TEXT NOT NULL,
          amount REAL NOT NULL CHECK (amount > 0),
          expense_date TEXT NOT NULL,
          payment_type TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Other',
          description TEXT NOT NULL DEFAULT '',
          paid_by TEXT NOT NULL,
          paid_by_consolidated TEXT NOT NULL DEFAULT '',
          paid_for TEXT NOT NULL,
          vendor TEXT NOT NULL DEFAULT '',
          receipt_url TEXT,
          archived_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date DESC);
        CREATE INDEX IF NOT EXISTS idx_expenses_project ON expenses(project_name);
        CREATE INDEX IF NOT EXISTS idx_expenses_payment_type ON expenses(payment_type);
        CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category);
      `);

      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(expenses)');
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has('paid_by_consolidated')) {
        await db.execAsync("ALTER TABLE expenses ADD COLUMN paid_by_consolidated TEXT NOT NULL DEFAULT ''");
      }
      if (!colNames.has('vendor')) {
        await db.execAsync("ALTER TABLE expenses ADD COLUMN vendor TEXT NOT NULL DEFAULT ''");
      }
      if (!colNames.has('archived_at')) {
        await db.execAsync('ALTER TABLE expenses ADD COLUMN archived_at TEXT');
      }

      return db;
    })();
  }
  return dbPromise;
}

async function getWebRows(): Promise<Expense[]> {
  const raw = await AsyncStorage.getItem(WEB_STORAGE_KEY);
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

async function setWebRows(rows: Expense[]): Promise<void> {
  await AsyncStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(rows));
}

export async function listLocalExpenses(): Promise<Expense[]> {
  if (Platform.OS === 'web') {
    const rows = await getWebRows();
    return rows
      .filter((r) => !r.archivedAt)
      .sort((a, b) => b.date.localeCompare(a.date) || Number(b.id) - Number(a.id));
  }

  const db = await getDb();
  const rows = await db.getAllAsync<RawSqliteExpense>(
    'SELECT * FROM expenses WHERE archived_at IS NULL ORDER BY expense_date DESC, id DESC',
  );
  return rows.map(mapRow);
}

export async function createLocalExpense(input: ExpenseInput): Promise<Expense> {
  const valid = validateInput(input);
  const now = new Date().toISOString();

  if (Platform.OS === 'web') {
    const rows = await getWebRows();
    const nextId = rows.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
    const created: Expense = {
      id: nextId,
      ...valid,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    rows.unshift(created);
    await setWebRows(rows);
    return created;
  }

  const db = await getDb();
  const result = await db.runAsync(
    `INSERT INTO expenses (
      project_name, amount, expense_date, payment_type, category,
      description, paid_by, paid_by_consolidated, paid_for, vendor, receipt_url, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      valid.project,
      valid.amount,
      valid.date,
      valid.paymentType,
      valid.category,
      valid.description,
      valid.paidBy,
      valid.paidByConsolidated || '',
      valid.paidFor,
      valid.vendor || '',
      valid.receipt ?? null,
      now,
      now,
    ],
  );
  const created = await db.getFirstAsync<RawSqliteExpense>(
    'SELECT * FROM expenses WHERE id = ?',
    [result.lastInsertRowId],
  );
  if (!created) throw new Error('Failed to read saved expense from device database.');
  return mapRow(created);
}

export async function updateLocalExpense(id: string | number, input: ExpenseInput): Promise<Expense> {
  const valid = validateInput(input);
  const now = new Date().toISOString();

  if (Platform.OS === 'web') {
    const rows = await getWebRows();
    const idx = rows.findIndex((r) => String(r.id) === String(id));
    if (idx === -1) throw new Error('Expense not found.');
    const updated: Expense = {
      ...rows[idx],
      ...valid,
      updatedAt: now,
    };
    rows[idx] = updated;
    await setWebRows(rows);
    return updated;
  }

  const db = await getDb();
  const result = await db.runAsync(
    `UPDATE expenses SET
      project_name = ?, amount = ?, expense_date = ?, payment_type = ?, category = ?,
      description = ?, paid_by = ?, paid_by_consolidated = ?, paid_for = ?, vendor = ?, receipt_url = ?, updated_at = ?
     WHERE id = ?`,
    [
      valid.project,
      valid.amount,
      valid.date,
      valid.paymentType,
      valid.category,
      valid.description,
      valid.paidBy,
      valid.paidByConsolidated || '',
      valid.paidFor,
      valid.vendor || '',
      valid.receipt ?? null,
      now,
      Number(id),
    ],
  );
  if (!result.changes) throw new Error('Expense not found.');
  const updated = await db.getFirstAsync<RawSqliteExpense>(
    'SELECT * FROM expenses WHERE id = ?',
    [Number(id)],
  );
  if (!updated) throw new Error('Failed to load updated expense.');
  return mapRow(updated);
}

export async function archiveLocalExpense(id: string | number): Promise<{ archived: boolean }> {
  const now = new Date().toISOString();
  if (Platform.OS === 'web') {
    const rows = await getWebRows();
    const idx = rows.findIndex((r) => String(r.id) === String(id));
    if (idx === -1) throw new Error('Expense not found.');
    rows[idx] = { ...rows[idx], archivedAt: now, updatedAt: now };
    await setWebRows(rows);
    return { archived: true };
  }

  const db = await getDb();
  const result = await db.runAsync(
    'UPDATE expenses SET archived_at = ?, updated_at = ? WHERE id = ?',
    [now, now, Number(id)],
  );
  if (!result.changes) throw new Error('Expense not found.');
  return { archived: true };
}

export async function deleteLocalExpense(id: string | number): Promise<{ deleted: boolean }> {
  if (Platform.OS === 'web') {
    const rows = await getWebRows();
    const next = rows.filter((r) => String(r.id) !== String(id));
    if (next.length === rows.length) throw new Error('Expense not found.');
    await setWebRows(next);
    return { deleted: true };
  }

  const db = await getDb();
  const result = await db.runAsync('DELETE FROM expenses WHERE id = ?', [Number(id)]);
  if (!result.changes) throw new Error('Expense not found.');
  return { deleted: true };
}

export async function saveLocalReceipt(uri: string, fileName?: string): Promise<{ url: string }> {
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) {
    return { url: uri };
  }

  const receiptsDir = `${FileSystem.documentDirectory}receipts/`;
  await FileSystem.makeDirectoryAsync(receiptsDir, { intermediates: true });

  const cleanName = (fileName || `receipt-${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const targetUri = `${receiptsDir}${Date.now()}-${cleanName}`;
  await FileSystem.copyAsync({ from: uri, to: targetUri });
  return { url: targetUri };
}

export async function checkLocalDbHealth(): Promise<{ ok: boolean; database: string; storage: string }> {
  if (Platform.OS === 'web') {
    return { ok: true, database: 'browser-storage', storage: 'device-browser' };
  }
  const db = await getDb();
  await db.getFirstAsync('SELECT 1 AS ok');
  return { ok: true, database: 'on-device-sqlite', storage: 'device-documents' };
}
