function getBucketKey(dateStr, granularity) {
  if (!dateStr || dateStr.length < 10) return dateStr || 'Unknown';
  if (granularity === 'daily') return dateStr;
  if (granularity === 'monthly') return dateStr.slice(0, 7);

  // Weekly: Monday-starting ISO week key YYYY-MM-DD
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const mondayOffset = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - mondayOffset);
  return dt.toISOString().slice(0, 10);
}

function formatBucketLabel(bucket, granularity) {
  if (granularity === 'monthly' && /^\d{4}-\d{2}$/.test(bucket)) {
    const [y, m] = bucket.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, 1));
    return dt.toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(bucket)) {
    const [y, m, d] = bucket.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const formatted = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
    return granularity === 'weekly' ? `Wk ${formatted}` : formatted;
  }
  return bucket;
}

function resolveTrendGranularity(rows, requested, startDate, endDate) {
  if (requested === 'daily' || requested === 'weekly' || requested === 'monthly') {
    return requested;
  }
  let minDate = startDate || '';
  let maxDate = endDate || '';
  if (!minDate || !maxDate) {
    for (const r of rows) {
      if (!minDate || r.date < minDate) minDate = r.date;
      if (!maxDate || r.date > maxDate) maxDate = r.date;
    }
  }
  if (!minDate || !maxDate) return 'monthly';
  const spanDays = Math.round((new Date(`${maxDate}T00:00:00Z`) - new Date(`${minDate}T00:00:00Z`)) / 86400000);
  if (spanDays <= 45) return 'daily';
  if (spanDays <= 180) return 'weekly';
  return 'monthly';
}

function aggregateDashboard(rows, filterOptions, options = {}) {
  let totalExpenses = 0;
  let highestExpense = 0;
  let thisMonth = 0;
  const nowMonth = new Date().toISOString().slice(0, 7);

  const projectMap = new Map();
  const userMap = new Map();
  const consolidatedMap = new Map();
  const createdByMap = new Map();
  const paymentMap = new Map();
  const categoryMap = new Map();
  const distinctUsers = new Set();

  const granularity = resolveTrendGranularity(
    rows,
    String(options.trendGranularity || 'auto').toLowerCase(),
    options.startDate,
    options.endDate,
  );
  const trendMap = new Map();

  for (const row of rows) {
    const amount = Number(row.amount || 0);
    totalExpenses += amount;
    if (amount > highestExpense) highestExpense = amount;
    if (String(row.date || '').slice(0, 7) === nowMonth) {
      thisMonth += amount;
    }

    const proj = (row.project || 'Unassigned').trim();
    const pEntry = projectMap.get(proj) || { project: proj, total: 0, count: 0 };
    pEntry.total += amount;
    pEntry.count += 1;
    projectMap.set(proj, pEntry);

    const paidBy = (row.paidBy || '').trim();
    if (paidBy) {
      distinctUsers.add(paidBy.toLowerCase());
      const uEntry = userMap.get(paidBy) || { username: paidBy, total: 0, count: 0 };
      uEntry.total += amount;
      uEntry.count += 1;
      userMap.set(paidBy, uEntry);
    }

    const consolidated = (row.paidByConsolidated || '').trim();
    if (consolidated) {
      const cEntry = consolidatedMap.get(consolidated) || { username: consolidated, total: 0, count: 0 };
      cEntry.total += amount;
      cEntry.count += 1;
      consolidatedMap.set(consolidated, cEntry);
    }

    if (row.createdByName) {
      const key = String(row.createdById || row.createdByName);
      distinctUsers.add(row.createdByName.trim().toLowerCase());
      const cbEntry = createdByMap.get(key) || {
        userId: row.createdById,
        username: row.createdByName,
        total: 0,
        count: 0,
      };
      cbEntry.total += amount;
      cbEntry.count += 1;
      createdByMap.set(key, cbEntry);
    }

    const payType = (row.paymentType || 'Other').trim();
    const payEntry = paymentMap.get(payType) || { type: payType, total: 0, count: 0 };
    payEntry.total += amount;
    payEntry.count += 1;
    paymentMap.set(payType, payEntry);

    const cat = (row.category || 'Other').trim();
    const catEntry = categoryMap.get(cat) || { category: cat, total: 0, count: 0 };
    catEntry.total += amount;
    catEntry.count += 1;
    categoryMap.set(cat, catEntry);

    const bucket = getBucketKey(row.date, granularity);
    const tEntry = trendMap.get(bucket) || { bucket, label: formatBucketLabel(bucket, granularity), total: 0, count: 0 };
    tEntry.total += amount;
    tEntry.count += 1;
    trendMap.set(bucket, tEntry);
  }

  const transactionCount = rows.length;
  const averageAmount = transactionCount > 0 ? totalExpenses / transactionCount : 0;
  const pct = (val) => (totalExpenses > 0 ? (val / totalExpenses) * 100 : 0);

  const byProject = Array.from(projectMap.values())
    .map((p) => ({
      project: p.project,
      total: Math.round(p.total * 100) / 100,
      count: p.count,
      average: Math.round((p.total / p.count) * 100) / 100,
      percentage: pct(p.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byUser = Array.from(userMap.values())
    .map((u) => ({
      username: u.username,
      total: Math.round(u.total * 100) / 100,
      count: u.count,
      average: Math.round((u.total / u.count) * 100) / 100,
      percentage: pct(u.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byConsolidatedUser = Array.from(consolidatedMap.values())
    .map((u) => ({
      username: u.username,
      total: Math.round(u.total * 100) / 100,
      count: u.count,
      average: Math.round((u.total / u.count) * 100) / 100,
      percentage: pct(u.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byCreatedBy = Array.from(createdByMap.values())
    .map((u) => ({
      userId: u.userId,
      username: u.username,
      total: Math.round(u.total * 100) / 100,
      count: u.count,
      average: Math.round((u.total / u.count) * 100) / 100,
      percentage: pct(u.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byPaymentType = Array.from(paymentMap.values())
    .map((p) => ({
      type: p.type,
      total: Math.round(p.total * 100) / 100,
      count: p.count,
      percentage: pct(p.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byCategory = Array.from(categoryMap.values())
    .map((c) => ({
      category: c.category,
      total: Math.round(c.total * 100) / 100,
      count: c.count,
      average: Math.round((c.total / c.count) * 100) / 100,
      percentage: pct(c.total),
    }))
    .sort((a, b) => b.total - a.total);

  const dateTrend = {
    granularity,
    points: Array.from(trendMap.values())
      .map((pt) => ({ ...pt, total: Math.round(pt.total * 100) / 100 }))
      .sort((a, b) => a.bucket.localeCompare(b.bucket)),
  };

  return {
    total: Math.round(totalExpenses * 100) / 100,
    averageAmount: Math.round(averageAmount * 100) / 100,
    count: transactionCount,
    projectCount: byProject.length,
    userCount: distinctUsers.size,
    highestExpense: Math.round(highestExpense * 100) / 100,
    thisMonth: Math.round(thisMonth * 100) / 100,
    kpis: {
      totalExpenses: Math.round(totalExpenses * 100) / 100,
      transactionCount,
      averageAmount: Math.round(averageAmount * 100) / 100,
      projectCount: byProject.length,
      userCount: distinctUsers.size,
      highestExpense: Math.round(highestExpense * 100) / 100,
      thisMonth: Math.round(thisMonth * 100) / 100,
    },
    filterOptions,
    byProject,
    byUser,
    byConsolidatedUser,
    byCreatedBy,
    byPaymentType,
    byCategory,
    dateTrend,
    recentTransactions: rows,
    recent: rows.slice(0, 5),
  };
}

module.exports = {
  aggregateDashboard,
  getBucketKey,
  formatBucketLabel,
  resolveTrendGranularity,
};
