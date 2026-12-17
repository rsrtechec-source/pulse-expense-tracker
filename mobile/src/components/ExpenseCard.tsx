import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CATEGORY_ICONS, PAYMENT_COLORS, formatDisplayDate, formatMoney } from '../constants';
import type { Expense } from '../types';

export function ExpenseCard({
  expense,
  canModify = true,
  onPress,
  onEdit,
  onDelete,
}: {
  expense: Expense;
  canModify?: boolean;
  onPress: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const iconName = CATEGORY_ICONS[expense.category] || 'receipt-outline';
  const paymentColor = PAYMENT_COLORS[expense.paymentType] || '#5145C8';

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
      <View style={styles.iconBox}>
        <Ionicons name={iconName} color="#5145C8" size={20} />
      </View>

      <View style={styles.main}>
        <View style={styles.topRow}>
          <Text style={styles.project} numberOfLines={1}>
            {expense.project}
          </Text>
          <Text style={styles.amount}>{formatMoney(Number(expense.amount))}</Text>
        </View>

        <Text style={styles.desc} numberOfLines={2}>
          {expense.description ? expense.description : `${expense.category} expense`}
        </Text>

        <View style={styles.badgeRow}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{formatDisplayDate(expense.date)}</Text>
          </View>
          <View style={[styles.badge, { backgroundColor: `${paymentColor}15` }]}>
            <View style={[styles.dot, { backgroundColor: paymentColor }]} />
            <Text style={[styles.badgeText, { color: paymentColor }]}>{expense.paymentType}</Text>
          </View>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{expense.category}</Text>
          </View>
        </View>

        <Text style={styles.people} numberOfLines={1}>
          Paid by <Text style={styles.peopleStrong}>{expense.paidBy}</Text> · Paid for{' '}
          <Text style={styles.peopleStrong}>{expense.paidFor}</Text>
        </Text>

        {expense.vendor || expense.paidByConsolidated ? (
          <Text style={styles.subMeta} numberOfLines={1}>
            {expense.vendor ? `Vendor: ${expense.vendor}` : ''}
            {expense.vendor && expense.paidByConsolidated ? '  ·  ' : ''}
            {expense.paidByConsolidated ? `Group: ${expense.paidByConsolidated}` : ''}
          </Text>
        ) : null}

        {expense.createdByName ? (
          <Text style={styles.addedBy} numberOfLines={1}>
            Created by {expense.createdByName}
          </Text>
        ) : null}

        <View style={styles.footer}>
          {expense.receipt ? (
            <View style={styles.receiptTag}>
              <Ionicons name="attach-outline" size={14} color="#14805C" />
              <Text style={styles.receiptTagText}>Receipt attached</Text>
            </View>
          ) : (
            <Text style={styles.noReceiptText}>No receipt</Text>
          )}

          {canModify ? (
            <View style={styles.actions}>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  onEdit();
                }}
                hitSlop={6}
                style={styles.actionButton}
              >
                <Ionicons name="create-outline" size={16} color="#5145C8" />
                <Text style={styles.editText}>Edit</Text>
              </Pressable>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
                hitSlop={6}
                style={styles.actionButton}
              >
                <Ionicons name="trash-outline" size={16} color="#C81E1E" />
                <Text style={styles.deleteText}>Delete</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={styles.readOnlyText}>View only</Text>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E9ECF5',
    padding: 13,
    marginBottom: 10,
  },
  cardPressed: {
    backgroundColor: '#FAF9FF',
    borderColor: '#D6D2F7',
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F0EEFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  main: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  project: { color: '#211F3D', fontSize: 14, fontWeight: '800', flex: 1 },
  amount: { color: '#211F3D', fontSize: 15, fontWeight: '900' },
  desc: { color: '#61677E', fontSize: 12, marginTop: 4, lineHeight: 17 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F3F4F9',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { color: '#555B73', fontSize: 11, fontWeight: '700' },
  people: { color: '#6E748B', fontSize: 12, marginTop: 8 },
  peopleStrong: { color: '#393B54', fontWeight: '700' },
  subMeta: { color: '#7D8398', fontSize: 11, marginTop: 3 },
  addedBy: { color: '#7D75CB', fontSize: 11, fontWeight: '700', marginTop: 3 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F2F3F8',
  },
  receiptTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  receiptTagText: { color: '#14805C', fontSize: 11, fontWeight: '800' },
  noReceiptText: { color: '#9BA1B4', fontSize: 11, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 14 },
  actionButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2 },
  editText: { color: '#5145C8', fontSize: 12, fontWeight: '800' },
  deleteText: { color: '#C81E1E', fontSize: 12, fontWeight: '800' },
  readOnlyText: { color: '#9BA1B4', fontSize: 11, fontWeight: '600' },
});
