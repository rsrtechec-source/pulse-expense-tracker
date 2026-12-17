const DEFAULT_TIMEOUT_MS = 8000;

let lastSyncStatus = {
  lastSuccessAt: null,
  lastError: null,
};

function getWebhookConfig() {
  const url = String(process.env.GOOGLE_SHEETS_WEBHOOK_URL || '').trim();
  const secret = String(process.env.GOOGLE_SHEETS_SECRET || '').trim();
  return { url, secret };
}

function isSheetsEnabled() {
  const { url } = getWebhookConfig();
  return /^https?:\/\//i.test(url);
}

function getSheetsStatus() {
  return {
    configured: isSheetsEnabled(),
    lastSuccessAt: lastSyncStatus.lastSuccessAt,
    lastError: lastSyncStatus.lastError,
  };
}

async function postToSheets(payload, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const { url, secret } = getWebhookConfig();
  if (!/^https?:\/\//i.test(url)) {
    return { skipped: true, reason: 'GOOGLE_SHEETS_WEBHOOK_URL is not configured.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, secret: secret || undefined }),
    });

    const text = await response.text();
    let parsed = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }

    if (!response.ok || parsed.ok === false || parsed.error) {
      const errMsg = parsed.error || `Google Sheets webhook failed with status ${response.status}`;
      lastSyncStatus.lastError = errMsg;
      throw new Error(errMsg);
    }

    lastSyncStatus = {
      lastSuccessAt: new Date().toISOString(),
      lastError: null,
    };
    return { skipped: false, response: parsed };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Google Sheets sync failed.';
    lastSyncStatus.lastError = errMsg;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function formatExpenseRow(expense) {
  return {
    id: expense.id,
    project: expense.project,
    amount: Number(expense.amount),
    date: expense.date,
    paymentType: expense.paymentType,
    category: expense.category,
    description: expense.description || '',
    paidBy: expense.paidBy,
    paidByConsolidated: expense.paidByConsolidated || '',
    paidFor: expense.paidFor,
    vendor: expense.vendor || '',
    addedBy: expense.createdByName || '',
    receipt: expense.receipt || '',
    createdAt: expense.createdAt || '',
    updatedAt: expense.updatedAt || '',
  };
}

async function syncExpenseUpsert(expense) {
  if (!isSheetsEnabled()) return { skipped: true };
  try {
    return await postToSheets({
      action: 'upsert',
      expense: formatExpenseRow(expense),
    });
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[Google Sheets sync upsert failed]', err);
    }
    return { skipped: false, error: err instanceof Error ? err.message : 'Sync failed' };
  }
}

async function syncExpenseDelete(id) {
  if (!isSheetsEnabled()) return { skipped: true };
  try {
    return await postToSheets({
      action: 'delete',
      id: String(id),
    });
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[Google Sheets sync delete failed]', err);
    }
    return { skipped: false, error: err instanceof Error ? err.message : 'Sync failed' };
  }
}

async function syncAllExpensesToSheets(expenses) {
  if (!isSheetsEnabled()) {
    throw new Error('GOOGLE_SHEETS_WEBHOOK_URL is not configured on the backend server.');
  }
  return postToSheets(
    {
      action: 'sync_all',
      expenses: expenses.map(formatExpenseRow),
    },
    25000,
  );
}

module.exports = {
  isSheetsEnabled,
  getSheetsStatus,
  syncExpenseUpsert,
  syncExpenseDelete,
  syncAllExpensesToSheets,
  formatExpenseRow,
};
