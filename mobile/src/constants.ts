import type { Ionicons } from '@expo/vector-icons';
import type { SortOrder } from './types';

export const PAYMENT_TYPES = [
  'UPI',
  'CASH',
  'Card',
  'Bank Transfer',
  'Credit Card',
  'Debit Card',
  'Cheque',
  'Other',
];

export const CATEGORIES = [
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

export const SORT_OPTIONS: Array<{ value: SortOrder; label: string }> = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'highest', label: 'Highest amount' },
  { value: 'lowest', label: 'Lowest amount' },
];

export const QUICK_DATE_PRESETS = [
  'Today',
  'Last 7 Days',
  'Last 30 Days',
  'This Month',
  'Last Month',
  'This Quarter',
  'This Year',
  'All Time',
] as const;

export type QuickDatePreset = (typeof QUICK_DATE_PRESETS)[number];

export const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
export const ALLOWED_RECEIPT_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

export const PAYMENT_COLORS: Record<string, string> = {
  UPI: '#5145C8',
  CASH: '#16A34A',
  Cash: '#16A34A',
  Card: '#D97706',
  'Credit Card': '#D97706',
  'Debit Card': '#2563EB',
  'Bank Transfer': '#0D9488',
  Cheque: '#9333EA',
  Other: '#64748B',
};

export const CATEGORY_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  'Materials/Labour': 'construct-outline',
  'Carpentry/Labour': 'hammer-outline',
  'Professional Fees': 'briefcase-outline',
  Office: 'business-outline',
  'Office Supplies': 'folder-open-outline',
  Utilities: 'flash-outline',
  Transport: 'car-outline',
  Painting: 'color-palette-outline',
  Travel: 'airplane-outline',
  Food: 'restaurant-outline',
  Accommodation: 'bed-outline',
  Software: 'laptop-outline',
  Marketing: 'megaphone-outline',
  Salary: 'people-outline',
  Equipment: 'hardware-chip-outline',
  Other: 'receipt-outline',
};

export function formatMoney(amount: number): string {
  const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `₹${safe.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function formatMoneyExact(amount: number): string {
  const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `₹${safe.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(y, m - 1, d);
  return check.getFullYear() === y && check.getMonth() === m - 1 && check.getDate() === d;
}

export function formatDisplayDate(dateStr: string): string {
  if (!isValidDateString(dateStr)) return dateStr || '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDmyDate(dateStr: string): string {
  if (!isValidDateString(dateStr)) return dateStr || 'Select date';
  const [y, m, d] = dateStr.split('-');
  return `${d}-${m}-${y}`;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatMonthLabel(monthKey: string): string {
  const m = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey || 'All Months';
  const idx = Number(m[2]) - 1;
  return idx >= 0 && idx < 12 ? `${MONTH_NAMES[idx]}-${m[1]}` : monthKey;
}

export function getMonthDateRange(monthKey: string): { startDate: string; endDate: string } {
  const m = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return { startDate: '', endDate: '' };
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return { startDate: '', endDate: '' };
  const start = new Date(year, monthIdx, 1);
  const end = new Date(year, monthIdx + 1, 0);
  return { startDate: getLocalDateString(start), endDate: getLocalDateString(end) };
}

export function getStartOfWeekDateString(now: Date = new Date()): string {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const mondayOffset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - mondayOffset);
  return getLocalDateString(start);
}

export function getCurrentMonthPrefix(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function getQuickDateRange(
  preset: QuickDatePreset,
  now: Date = new Date(),
): { startDate: string; endDate: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayStr = getLocalDateString(today);

  switch (preset) {
    case 'Today':
      return { startDate: todayStr, endDate: todayStr };
    case 'Last 7 Days': {
      const start = new Date(today);
      start.setDate(today.getDate() - 6);
      return { startDate: getLocalDateString(start), endDate: todayStr };
    }
    case 'Last 30 Days': {
      const start = new Date(today);
      start.setDate(today.getDate() - 29);
      return { startDate: getLocalDateString(start), endDate: todayStr };
    }
    case 'This Month': {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return { startDate: getLocalDateString(start), endDate: getLocalDateString(end) };
    }
    case 'Last Month': {
      const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const end = new Date(today.getFullYear(), today.getMonth(), 0);
      return { startDate: getLocalDateString(start), endDate: getLocalDateString(end) };
    }
    case 'This Quarter': {
      const qMonth = Math.floor(today.getMonth() / 3) * 3;
      const start = new Date(today.getFullYear(), qMonth, 1);
      const end = new Date(today.getFullYear(), qMonth + 3, 0);
      return { startDate: getLocalDateString(start), endDate: getLocalDateString(end) };
    }
    case 'This Year': {
      const start = new Date(today.getFullYear(), 0, 1);
      const end = new Date(today.getFullYear(), 11, 31);
      return { startDate: getLocalDateString(start), endDate: getLocalDateString(end) };
    }
    case 'All Time':
    default:
      return { startDate: '', endDate: '' };
  }
}
