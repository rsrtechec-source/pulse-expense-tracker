import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDashboardData, filterAndSortExpenses } from '../src/utils/calculations';
import {
  formatDmyDate,
  formatMoney,
  formatMoneyExact,
  formatMonthLabel,
  getLocalDateString,
  getMonthDateRange,
  getQuickDateRange,
  isValidDateString,
} from '../src/constants';
import type { Expense } from '../src/types';

const SAMPLE_EXPENSES: Expense[] = [
  {
    id: 1,
    project: 'Apollo Office',
    amount: 1200,
    date: '2026-12-14',
    paymentType: 'UPI',
    category: 'Office Supplies',
    description: 'Stationery bundle',
    paidBy: 'Aarav',
    paidFor: 'Admin Team',
    vendor: 'Staples',
    createdById: 10,
    createdByName: 'Aarav',
    receipt: 'http://localhost:4000/uploads/r1.jpg',
  },
  {
    id: 2,
    project: 'Apollo Office',
    amount: 800,
    date: '2026-12-15',
    paymentType: 'Cash',
    category: 'Food',
    description: 'Team lunch',
    paidBy: 'Meera',
    paidFor: 'Apollo Team',
    vendor: 'Tiffin Hub',
    createdById: 20,
    createdByName: 'Meera',
    receipt: null,
  },
  {
    id: 3,
    project: 'Cloud Migration',
    amount: 3000,
    date: '2026-11-20',
    paymentType: 'Credit Card',
    category: 'Software',
    description: 'Cloud hosting renewal',
    paidBy: 'Vikram',
    paidFor: 'Infrastructure',
    receipt: null,
  },
];

test('constants date and money helpers behave accurately', () => {
  assert.equal(isValidDateString('2026-12-15'), true);
  assert.equal(isValidDateString('2026-02-30'), false);
  assert.equal(formatMoney(12500), '₹12,500');
  assert.equal(formatMoneyExact(150000), '₹1,50,000.00');
  assert.equal(formatDmyDate('2026-08-01'), '01-08-2026');
  assert.match(getLocalDateString(new Date(2026, 11, 15)), /^2026-12-15$/);

  const ref = new Date(2026, 7, 15, 10, 0, 0); // Aug 15, 2026
  assert.deepEqual(getQuickDateRange('This Month', ref), {
    startDate: '2026-08-01',
    endDate: '2026-08-31',
  });
  assert.deepEqual(getQuickDateRange('Last Month', ref), {
    startDate: '2026-07-01',
    endDate: '2026-07-31',
  });
  assert.deepEqual(getQuickDateRange('All Time', ref), {
    startDate: '',
    endDate: '',
  });
  assert.equal(formatMonthLabel('2026-08'), 'August-2026');
  assert.deepEqual(getMonthDateRange('2026-08'), {
    startDate: '2026-08-01',
    endDate: '2026-08-31',
  });
});

test('computeDashboardData calculates accurate totals, KPIs, and breakdowns', () => {
  const now = new Date(2026, 11, 15, 11, 0, 0); // Dec 15, 2026 (Tuesday)
  const dash = computeDashboardData(SAMPLE_EXPENSES, {}, now);

  assert.equal(dash.total, 5000);
  assert.equal(dash.count, 3);
  assert.equal(dash.projectCount, 2);
  assert.equal(dash.userCount, 3);
  assert.equal(dash.highestExpense, 3000);
  assert.equal(Math.round(dash.averageAmount * 100) / 100, 1666.67);
  assert.equal(dash.thisMonth, 2000);
  assert.equal(dash.kpis.totalExpenses, 5000);
  assert.equal(dash.kpis.highestExpense, 3000);

  assert.equal(dash.byProject[0].project, 'Cloud Migration');
  assert.equal(dash.byProject[0].percentage, 60);
  assert.equal(dash.byProject[1].project, 'Apollo Office');
  assert.equal(dash.byProject[1].percentage, 40);

  assert.equal(dash.byPaymentType.length, 3);
  const upi = dash.byPaymentType.find((p) => p.type === 'UPI');
  assert.equal(upi?.total, 1200);
  assert.equal(dash.byCategory.length, 3);
  assert.ok(dash.dateTrend.points.length >= 2);
  assert.equal(dash.recent[0].id, 2);
  assert.equal(dash.recentTransactions.length, 3);
});

test('computeDashboardData supports combined AND filters for project, username, and date range', () => {
  const now = new Date(2026, 11, 15, 11, 0, 0);
  const dash = computeDashboardData(
    SAMPLE_EXPENSES,
    {
      projectName: 'Apollo Office',
      username: 'Meera',
      category: 'Food',
      paymentType: 'Cash',
      vendor: 'Tiffin Hub',
      startDate: '2026-12-14',
      endDate: '2026-12-15',
    },
    now,
  );

  assert.equal(dash.total, 800);
  assert.equal(dash.count, 1);
  assert.equal(dash.projectCount, 1);
  assert.equal(dash.userCount, 1);
  assert.equal(dash.highestExpense, 800);
  assert.equal(dash.recentTransactions[0].id, 2);
  assert.deepEqual(dash.filterOptions.projects, ['Apollo Office', 'Cloud Migration']);
  assert.deepEqual(dash.filterOptions.vendors, ['Staples', 'Tiffin Hub']);
  assert.deepEqual(dash.filterOptions.months, ['2026-12', '2026-11']);
});

test('filterAndSortExpenses filters by search, project, category, paymentType, date range, and sorts', () => {
  const filtered = filterAndSortExpenses(SAMPLE_EXPENSES, {
    search: 'apollo',
    project: 'Apollo Office',
    category: 'All',
    paymentType: 'All',
    fromDate: '2026-12-14',
    toDate: '2026-12-15',
    sort: 'oldest',
  });

  assert.equal(filtered.length, 2);
  assert.equal(filtered[0].id, 1);
  assert.equal(filtered[1].id, 2);

  const byCat = filterAndSortExpenses(SAMPLE_EXPENSES, {
    search: '',
    project: 'All',
    category: 'Software',
    paymentType: 'Credit Card',
    fromDate: '',
    toDate: '',
    sort: 'highest',
  });
  assert.equal(byCat.length, 1);
  assert.equal(byCat[0].id, 3);

  const byCreator = filterAndSortExpenses(SAMPLE_EXPENSES, {
    search: '',
    project: 'All',
    category: 'All',
    paymentType: 'All',
    fromDate: '',
    toDate: '',
    createdById: '20',
    sort: 'newest',
  });
  assert.equal(byCreator.length, 1);
  assert.equal(byCreator[0].id, 2);

  // Secondary sorting by createdAt DESC when expense date ties
  const tiedSameDate: Expense[] = [
    { ...SAMPLE_EXPENSES[0], id: 101, date: '2026-12-20', createdAt: '2026-12-20T09:00:00.000Z' },
    { ...SAMPLE_EXPENSES[0], id: 102, date: '2026-12-20', createdAt: '2026-12-20T14:30:00.000Z' },
  ];
  const sortedNewest = filterAndSortExpenses(tiedSameDate, {
    search: '',
    project: 'All',
    category: 'All',
    paymentType: 'All',
    fromDate: '',
    toDate: '',
    sort: 'newest',
  });
  assert.equal(sortedNewest[0].id, 102);
  assert.equal(sortedNewest[1].id, 101);
});
