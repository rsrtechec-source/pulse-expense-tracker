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

async function getSheetsStatus(pool = null) {
  let pendingCount = 0;
  if (pool) {
    try {
      const res = await pool.query('SELECT COUNT(*)::int AS count FROM sheets_sync_queue');
      pendingCount = Number(res.rows[0]?.count || 0);
    } catch {
      pendingCount = 0;
    }
  }
  return {
    configured: isSheetsEnabled(),
    pendingCount,
    lastSuccessAt: lastSyncStatus.lastSuccessAt,
    lastError: lastSyncStatus.lastError,
  };
}

async function postToSheets(payload, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const { url, secret } = getWebhookConfig();
  if (!/^https?:\/\//i.test(url)) {
    return { skipped: true, status: 'not_configured', reason: 'GOOGLE_SHEETS_WEBHOOK_URL is not configured.' };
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
    return { skipped: false, synced: true, status: 'synced', response: parsed };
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

async function queuePendingSync(pool, expenseId, action, payload, errorMsg) {
  if (!pool) return;
  try {
    if (expenseId) {
      await pool.query('DELETE FROM sheets_sync_queue WHERE expense_id = $1', [expenseId]);
    }
    await pool.query(
      `INSERT INTO sheets_sync_queue (expense_id, action, payload, attempts, last_error, next_retry_at)
       VALUES ($1, $2, $3::jsonb, 1, $4, NOW() + interval '1 minute')`,
      [expenseId ? Number(expenseId) : null, action, JSON.stringify(payload || {}), String(errorMsg || '')],
    );
    if (expenseId && action === 'upsert') {
      await pool.query(
        `UPDATE expenses SET sheets_sync_status = 'pending', sheets_sync_error = $1 WHERE id = $2`,
        [String(errorMsg || 'Sync pending retry'), Number(expenseId)],
      );
    }
  } catch {
    // Non-fatal in mock pool environments without queue SQL
  }
}

async function markExpenseSynced(pool, expenseId) {
  if (!pool || !expenseId) return;
  try {
    await pool.query('DELETE FROM sheets_sync_queue WHERE expense_id = $1', [Number(expenseId)]);
    await pool.query(
      `UPDATE expenses SET sheets_sync_status = 'synced', sheets_sync_error = '', sheets_synced_at = NOW() WHERE id = $1`,
      [Number(expenseId)],
    );
  } catch {
    // Non-fatal if mocked
  }
}

async function syncExpenseUpsert(expense, pool = null) {
  if (!isSheetsEnabled()) {
    if (pool && expense?.id) {
      try {
        await pool.query(`UPDATE expenses SET sheets_sync_status = 'not_configured', sheets_sync_error = '' WHERE id = $1`, [
          Number(expense.id),
        ]);
      } catch {}
    }
    return { skipped: true, status: 'not_configured' };
  }

  const formatted = formatExpenseRow(expense);
  try {
    const res = await postToSheets({ action: 'upsert', expense: formatted });
    await markExpenseSynced(pool, expense.id);
    return res;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Sync failed';
    if (process.env.NODE_ENV !== 'test') {
      console.error('[Google Sheets sync upsert failed, queued for retry]', errMsg);
    }
    await queuePendingSync(pool, expense.id, 'upsert', { expense: formatted }, errMsg);
    return { skipped: false, synced: false, pending: true, status: 'pending', error: errMsg };
  }
}

async function syncExpenseDelete(id, pool = null) {
  if (!isSheetsEnabled()) return { skipped: true, status: 'not_configured' };
  try {
    const res = await postToSheets({ action: 'delete', id: String(id) });
    if (pool && id) {
      try {
        await pool.query('DELETE FROM sheets_sync_queue WHERE expense_id = $1', [Number(id)]);
      } catch {}
    }
    return res;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Sync failed';
    if (process.env.NODE_ENV !== 'test') {
      console.error('[Google Sheets sync delete failed, queued for retry]', errMsg);
    }
    await queuePendingSync(pool, id, 'delete', { id: String(id) }, errMsg);
    return { skipped: false, synced: false, pending: true, status: 'pending', error: errMsg };
  }
}

async function syncAllExpensesToSheets(expenses, pool = null) {
  if (!isSheetsEnabled()) {
    throw new Error('GOOGLE_SHEETS_WEBHOOK_URL is not configured on the backend server.');
  }
  const res = await postToSheets(
    {
      action: 'sync_all',
      expenses: expenses.map(formatExpenseRow),
    },
    25000,
  );
  if (pool) {
    try {
      await pool.query('DELETE FROM sheets_sync_queue');
      await pool.query(
        `UPDATE expenses SET sheets_sync_status = 'synced', sheets_sync_error = '', sheets_synced_at = NOW() WHERE archived_at IS NULL`,
      );
    } catch {}
  }
  return res;
}

async function processPendingSheetsQueue(pool, { force = false } = {}) {
  if (!pool || !isSheetsEnabled()) {
    return { processed: 0, succeeded: 0, remaining: 0 };
  }
  let jobs;
  try {
    const querySql = force
      ? 'SELECT id, expense_id, action, payload, attempts FROM sheets_sync_queue ORDER BY id ASC LIMIT 20'
      : 'SELECT id, expense_id, action, payload, attempts FROM sheets_sync_queue WHERE next_retry_at <= NOW() ORDER BY id ASC LIMIT 20';
    const res = await pool.query(querySql);
    jobs = res.rows;
  } catch {
    return { processed: 0, succeeded: 0, remaining: 0 };
  }

  let succeeded = 0;
  for (const job of jobs) {
    try {
      if (job.action === 'upsert' && job.payload?.expense) {
        await postToSheets({ action: 'upsert', expense: job.payload.expense });
        await markExpenseSynced(pool, job.expense_id);
      } else if (job.action === 'delete') {
        await postToSheets({ action: 'delete', id: String(job.payload?.id || job.expense_id) });
        await pool.query('DELETE FROM sheets_sync_queue WHERE id = $1', [job.id]);
      } else {
        await pool.query('DELETE FROM sheets_sync_queue WHERE id = $1', [job.id]);
      }
      succeeded += 1;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Retry failed';
      const backoffMins = Math.min((Number(job.attempts || 0) + 1) * 2, 30);
      await pool.query(
        `UPDATE sheets_sync_queue
         SET attempts = attempts + 1, last_error = $1, next_retry_at = NOW() + ($2 || ' minutes')::interval, updated_at = NOW()
         WHERE id = $3`,
        [errMsg, String(backoffMins), job.id],
      );
      if (job.expense_id && job.action === 'upsert') {
        await pool.query('UPDATE expenses SET sheets_sync_error = $1 WHERE id = $2', [errMsg, job.expense_id]);
      }
    }
  }

  const countRes = await pool.query('SELECT COUNT(*)::int AS count FROM sheets_sync_queue');
  return {
    processed: jobs.length,
    succeeded,
    remaining: Number(countRes.rows[0]?.count || 0),
  };
}

module.exports = {
  isSheetsEnabled,
  getSheetsStatus,
  syncExpenseUpsert,
  syncExpenseDelete,
  syncAllExpensesToSheets,
  processPendingSheetsQueue,
  formatExpenseRow,
};
