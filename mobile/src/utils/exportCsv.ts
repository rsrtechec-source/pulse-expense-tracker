import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';
import { getLocalDateString } from '../constants';
import type { Expense } from '../types';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildExpensesCsv(expenses: Expense[]): string {
  const headers = [
    'ID',
    'Project',
    'Amount (INR)',
    'Date',
    'Payment Type',
    'Category',
    'Vendor',
    'Description',
    'Paid By',
    'Consolidated Paid By',
    'Paid For',
    'Added By',
    'Receipt',
    'Created At',
    'Updated At',
  ];

  const rows = expenses.map((e) =>
    [
      e.id,
      e.project,
      Number(e.amount || 0).toFixed(2),
      e.date,
      e.paymentType,
      e.category,
      e.vendor || '',
      e.description || '',
      e.paidBy,
      e.paidByConsolidated || '',
      e.paidFor,
      e.createdByName || '',
      e.receipt || '',
      e.createdAt || '',
      e.updatedAt || '',
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [headers.join(','), ...rows].join('\n');
}

export async function exportExpensesCsv(expenses: Expense[], label = 'all'): Promise<void> {
  if (!expenses.length) {
    throw new Error('No expenses to export.');
  }

  const csv = buildExpensesCsv(expenses);
  const dateStamp = getLocalDateString();
  const safeLabel = label.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  const filename = `pulse-expenses-${safeLabel}-${dateStamp}.csv`;

  if (Platform.OS === 'web') {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return;
  }

  if (FileSystem.cacheDirectory && (await Sharing.isAvailableAsync())) {
    const fileUri = `${FileSystem.cacheDirectory}${filename}`;
    await FileSystem.writeAsStringAsync(fileUri, csv, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    await Sharing.shareAsync(fileUri, {
      mimeType: 'text/csv',
      dialogTitle: 'Export PULSE Expenses CSV',
      UTI: 'public.comma-separated-values-text',
    });
    return;
  }

  await Share.share({
    title: filename,
    message: csv,
  });
}
