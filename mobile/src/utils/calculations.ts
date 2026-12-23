import { getCurrentMonthPrefix } from '../constants';
import type { DashboardData, DashboardFilterQuery, Expense, SortOrder, TrendGranularity } from '../types';

export type ExpenseFilters = {
  search: string;
  project: string;
  category: string;
  paymentType: string;
  fromDate: string;
  toDate: string;
  createdById?: string;
  sort: SortOrder;
};

export function compareExpensesByDateDesc(a: Expense, b: Expense): number {
  const dateDiff = (b.date || '').localeCompare(a.date || '');
  if (dateDiff !== 0) return dateDiff;
  const createdDiff = (b.createdAt || '').localeCompare(a.createdAt || '');
  if (createdDiff !== 0) return createdDiff;
  return Number(b.id || 0) - Number(a.id || 0);
}

function getBucketKey(dateStr: string, granularity: 'daily' | 'weekly' | 'monthly'): string {
  if (!dateStr || dateStr.length < 10) return dateStr || 'Unknown';
  if (granularity === 'daily') return dateStr;
  if (granularity === 'monthly') return dateStr.slice(0, 7);

  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const mondayOffset = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - mondayOffset);
  return dt.toISOString().slice(0, 10);
}

function formatBucketLabel(bucket: string, granularity: 'daily' | 'weekly' | 'monthly'): string {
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

function resolveTrendGranularity(
  rows: Expense[],
  requested: TrendGranularity = 'auto',
  startDate?: string,
  endDate?: string,
): 'daily' | 'weekly' | 'monthly' {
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
  const spanDays = Math.round(
    (new Date(`${maxDate}T00:00:00Z`).getTime() - new Date(`${minDate}T00:00:00Z`).getTime()) / 86400000,
  );
  if (spanDays <= 45) return 'daily';
  if (spanDays <= 180) return 'weekly';
  return 'monthly';
}

export function sortExpensesList(rows: Expense[], sort: SortOrder = 'newest'): Expense[] {
  return rows.slice().sort((a, b) => {
    switch (sort) {
      case 'oldest': {
        const diff = (a.date || '').localeCompare(b.date || '');
        if (diff !== 0) return diff;
        const createdDiff = (a.createdAt || '').localeCompare(b.createdAt || '');
        return createdDiff !== 0 ? createdDiff : Number(a.id || 0) - Number(b.id || 0);
      }
      case 'highest':
        return Number(b.amount || 0) - Number(a.amount || 0) || compareExpensesByDateDesc(a, b);
      case 'lowest':
        return Number(a.amount || 0) - Number(b.amount || 0) || compareExpensesByDateDesc(a, b);
      case 'newest':
      default:
        return compareExpensesByDateDesc(a, b);
    }
  });
}

export function filterAndSortExpenses(items: Expense[], filters: ExpenseFilters): Expense[] {
  const query = filters.search.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (item.archivedAt) return false;
    if (filters.project !== 'All' && filters.project !== 'All Projects' && item.project !== filters.project) return false;
    if (filters.category !== 'All' && item.category !== filters.category) return false;
    if (filters.paymentType !== 'All' && item.paymentType !== filters.paymentType) return false;
    if (filters.fromDate && item.date < filters.fromDate) return false;
    if (filters.toDate && item.date > filters.toDate) return false;
    if (filters.createdById && String(item.createdById ?? '') !== String(filters.createdById)) return false;

    if (query) {
      const haystack = [
        item.project,
        item.description,
        item.paidBy,
        item.paidByConsolidated || '',
        item.paidFor,
        item.vendor || '',
        item.createdByName || '',
        item.category,
        item.paymentType,
        item.date,
        String(item.amount),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });

  return sortExpensesList(filtered, filters.sort);
}

export function computeDashboardData(
  items: Expense[],
  query: DashboardFilterQuery = {},
  now: Date = new Date(),
): DashboardData {
  const activeItems = items.filter((i) => !i.archivedAt);

  // Build unfiltered distinct filter options
  const projectSet = new Set<string>();
  const paidBySet = new Set<string>();
  const consolidatedSet = new Set<string>();
  const vendorSet = new Set<string>();
  const categorySet = new Set<string>();
  const paymentTypeSet = new Set<string>();
  const monthSet = new Set<string>();
  const createdByOptionsMap = new Map<string, { id: string | number; name: string }>();

  for (const item of activeItems) {
    if (item.project) projectSet.add(item.project);
    if (item.paidBy) paidBySet.add(item.paidBy);
    if (item.paidByConsolidated) consolidatedSet.add(item.paidByConsolidated);
    if (item.vendor) vendorSet.add(item.vendor);
    if (item.category) categorySet.add(item.category);
    if (item.paymentType) paymentTypeSet.add(item.paymentType);
    if (item.date && /^\d{4}-\d{2}/.test(item.date)) monthSet.add(item.date.slice(0, 7));
    if (item.createdById && item.createdByName) {
      createdByOptionsMap.set(String(item.createdById), {
        id: item.createdById,
        name: item.createdByName,
      });
    }
  }

  // Apply combined AND filters
  const search = (query.q || '').trim().toLowerCase();
  const filtered = sortExpensesList(
    activeItems.filter((item) => {
      if (query.projectName && query.projectName !== 'All Projects' && query.projectName !== 'All') {
        if (item.project !== query.projectName) return false;
      }
      if (query.username && query.username !== 'All Users' && query.username !== 'All') {
        if (item.paidBy !== query.username) return false;
      }
      if (query.paidByGroup && query.paidByGroup !== 'All Users' && query.paidByGroup !== 'All') {
        if ((item.paidByConsolidated || '') !== query.paidByGroup) return false;
      }
      if (query.createdBy && query.createdBy !== 'All Users' && query.createdBy !== 'All') {
        if (String(item.createdById ?? '') !== String(query.createdBy)) return false;
      }
      if (query.category && query.category !== 'All Categories' && query.category !== 'All') {
        if (item.category !== query.category) return false;
      }
      if (query.paymentType && query.paymentType !== 'All Payment Modes' && query.paymentType !== 'All') {
        if (item.paymentType !== query.paymentType) return false;
      }
      if (query.vendor && query.vendor !== 'All Vendors' && query.vendor !== 'All') {
        if ((item.vendor || '') !== query.vendor) return false;
      }
      if (query.startDate && item.date < query.startDate) return false;
      if (query.endDate && item.date > query.endDate) return false;
      if (search) {
        const haystack = [
          item.project,
          item.description,
          item.paidBy,
          item.paidByConsolidated || '',
          item.paidFor,
          item.vendor || '',
          item.createdByName || '',
          item.category,
          item.paymentType,
          item.date,
          String(item.amount),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    }),
    query.sort || 'newest',
  );

  let total = 0;
  let highestExpense = 0;
  let thisMonth = 0;
  const monthPrefix = getCurrentMonthPrefix(now);

  const projectMap = new Map<string, { total: number; count: number }>();
  const userMap = new Map<string, { total: number; count: number }>();
  const consolidatedMap = new Map<string, { total: number; count: number }>();
  const createdByMap = new Map<string, { userId: string | number | null; username: string; total: number; count: number }>();
  const paymentMap = new Map<string, { total: number; count: number }>();
  const categoryMap = new Map<string, { total: number; count: number }>();
  const distinctUsers = new Set<string>();

  const granularity = resolveTrendGranularity(
    filtered,
    query.trendGranularity || 'auto',
    query.startDate,
    query.endDate,
  );
  const trendMap = new Map<string, { bucket: string; label: string; total: number; count: number }>();

  for (const item of filtered) {
    const amount = Number(item.amount || 0);
    total += amount;
    if (amount > highestExpense) highestExpense = amount;
    if ((item.date || '').slice(0, 7) === monthPrefix) thisMonth += amount;

    const projName = (item.project || 'Unassigned').trim();
    const proj = projectMap.get(projName) || { total: 0, count: 0 };
    proj.total += amount;
    proj.count += 1;
    projectMap.set(projName, proj);

    const paidBy = (item.paidBy || '').trim();
    if (paidBy) {
      distinctUsers.add(paidBy.toLowerCase());
      const u = userMap.get(paidBy) || { total: 0, count: 0 };
      u.total += amount;
      u.count += 1;
      userMap.set(paidBy, u);
    }

    const consolidated = (item.paidByConsolidated || '').trim();
    if (consolidated) {
      const c = consolidatedMap.get(consolidated) || { total: 0, count: 0 };
      c.total += amount;
      c.count += 1;
      consolidatedMap.set(consolidated, c);
    }

    if (item.createdByName) {
      distinctUsers.add(item.createdByName.trim().toLowerCase());
      const key = String(item.createdById || item.createdByName);
      const cb = createdByMap.get(key) || {
        userId: item.createdById ?? null,
        username: item.createdByName,
        total: 0,
        count: 0,
      };
      cb.total += amount;
      cb.count += 1;
      createdByMap.set(key, cb);
    }

    const payType = (item.paymentType || 'Other').trim();
    const pay = paymentMap.get(payType) || { total: 0, count: 0 };
    pay.total += amount;
    pay.count += 1;
    paymentMap.set(payType, pay);

    const cat = (item.category || 'Other').trim();
    const catEntry = categoryMap.get(cat) || { total: 0, count: 0 };
    catEntry.total += amount;
    catEntry.count += 1;
    categoryMap.set(cat, catEntry);

    const bucket = getBucketKey(item.date, granularity);
    const tEntry = trendMap.get(bucket) || {
      bucket,
      label: formatBucketLabel(bucket, granularity),
      total: 0,
      count: 0,
    };
    tEntry.total += amount;
    tEntry.count += 1;
    trendMap.set(bucket, tEntry);
  }

  const count = filtered.length;
  const averageAmount = count > 0 ? total / count : 0;
  const pct = (val: number) => (total > 0 ? (val / total) * 100 : 0);

  const byProject = Array.from(projectMap.entries())
    .map(([project, stats]) => ({
      project,
      total: Math.round(stats.total * 100) / 100,
      count: stats.count,
      average: Math.round((stats.total / stats.count) * 100) / 100,
      percentage: pct(stats.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byUser = Array.from(userMap.entries())
    .map(([username, stats]) => ({
      username,
      total: Math.round(stats.total * 100) / 100,
      count: stats.count,
      average: Math.round((stats.total / stats.count) * 100) / 100,
      percentage: pct(stats.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byConsolidatedUser = Array.from(consolidatedMap.entries())
    .map(([username, stats]) => ({
      username,
      total: Math.round(stats.total * 100) / 100,
      count: stats.count,
      average: Math.round((stats.total / stats.count) * 100) / 100,
      percentage: pct(stats.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byCreatedBy = Array.from(createdByMap.values())
    .map((stats) => ({
      userId: stats.userId,
      username: stats.username,
      total: Math.round(stats.total * 100) / 100,
      count: stats.count,
      average: Math.round((stats.total / stats.count) * 100) / 100,
      percentage: pct(stats.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byPaymentType = Array.from(paymentMap.entries())
    .map(([type, stats]) => ({
      type,
      total: Math.round(stats.total * 100) / 100,
      count: stats.count,
      percentage: pct(stats.total),
    }))
    .sort((a, b) => b.total - a.total);

  const byCategory = Array.from(categoryMap.entries())
    .map(([category, stats]) => ({
      category,
      total: Math.round(stats.total * 100) / 100,
      count: stats.count,
      average: Math.round((stats.total / stats.count) * 100) / 100,
      percentage: pct(stats.total),
    }))
    .sort((a, b) => b.total - a.total);

  const dateTrend = {
    granularity,
    points: Array.from(trendMap.values())
      .map((pt) => ({ ...pt, total: Math.round(pt.total * 100) / 100 }))
      .sort((a, b) => a.bucket.localeCompare(b.bucket)),
  };

  return {
    total: Math.round(total * 100) / 100,
    averageAmount: Math.round(averageAmount * 100) / 100,
    count,
    projectCount: byProject.length,
    userCount: distinctUsers.size,
    highestExpense: Math.round(highestExpense * 100) / 100,
    thisMonth: Math.round(thisMonth * 100) / 100,
    kpis: {
      totalExpenses: Math.round(total * 100) / 100,
      transactionCount: count,
      averageAmount: Math.round(averageAmount * 100) / 100,
      projectCount: byProject.length,
      userCount: distinctUsers.size,
      highestExpense: Math.round(highestExpense * 100) / 100,
      thisMonth: Math.round(thisMonth * 100) / 100,
    },
    filterOptions: {
      projects: Array.from(projectSet).sort((a, b) => a.localeCompare(b)),
      paidByUsers: Array.from(paidBySet).sort((a, b) => a.localeCompare(b)),
      consolidatedUsers: Array.from(consolidatedSet).sort((a, b) => a.localeCompare(b)),
      createdByUsers: Array.from(createdByOptionsMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
      vendors: Array.from(vendorSet).sort((a, b) => a.localeCompare(b)),
      categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
      paymentTypes: Array.from(paymentTypeSet).sort((a, b) => a.localeCompare(b)),
      months: Array.from(monthSet).sort((a, b) => b.localeCompare(a)),
    },
    byProject,
    byUser,
    byConsolidatedUser,
    byCreatedBy,
    byPaymentType,
    byCategory,
    dateTrend,
    recentTransactions: filtered,
    recent: filtered.slice(0, 5),
  };
}
