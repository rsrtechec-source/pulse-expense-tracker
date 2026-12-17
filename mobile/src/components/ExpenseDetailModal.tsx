import React, { useEffect, useState } from 'react';
import {
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { getExternalReceiptUrl, getReceiptImageSource, resolveReceiptUrl } from '../api';
import { CATEGORY_ICONS, PAYMENT_COLORS, formatDisplayDate, formatMoney } from '../constants';
import type { Expense } from '../types';

export function ExpenseDetailModal({
  expense,
  canModify = true,
  onClose,
  onEdit,
  onArchive,
  onDelete,
}: {
  expense: Expense | null;
  canModify?: boolean;
  onClose: () => void;
  onEdit: (expense: Expense) => void;
  onArchive?: (expense: Expense) => void;
  onDelete: (expense: Expense) => void;
}) {
  const [imageFullscreen, setImageFullscreen] = useState(false);
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageFullscreen(false);
    setImageError(false);
  }, [expense?.id, expense?.receipt]);

  if (!expense) return null;

  const receiptUrl = resolveReceiptUrl(expense.receipt);
  const isRemoteReceipt = Boolean(receiptUrl && /^https?:\/\//i.test(receiptUrl));
  const receiptSource = receiptUrl ? getReceiptImageSource(receiptUrl) : undefined;
  const paymentColor = PAYMENT_COLORS[expense.paymentType] || '#5145C8';
  const categoryIcon = CATEGORY_ICONS[expense.category] || 'receipt-outline';

  const openReceiptExternally = () => {
    if (receiptUrl && isRemoteReceipt) {
      Linking.openURL(getExternalReceiptUrl(receiptUrl)).catch(() => undefined);
    }
  };

  return (
    <Modal visible={!!expense} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Pressable onPress={onClose} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={22} color="#211F3D" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Expense Details</Text>
            <Text style={styles.headerSubtitle}>Transaction #{expense.id}</Text>
          </View>
          {canModify ? (
            <Pressable
              onPress={() => {
                onClose();
                onEdit(expense);
              }}
              style={styles.editHeaderBtn}
            >
              <Ionicons name="create-outline" size={18} color="#5145C8" />
              <Text style={styles.editHeaderText}>Edit</Text>
            </Pressable>
          ) : null}
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.heroCard}>
            <Text style={styles.heroLabel}>AMOUNT PAID</Text>
            <Text style={styles.heroAmount}>{formatMoney(Number(expense.amount))}</Text>
            <View style={styles.heroBadges}>
              <View style={styles.heroBadge}>
                <Ionicons name={categoryIcon} size={14} color="#FFFFFF" />
                <Text style={styles.heroBadgeText}>{expense.category}</Text>
              </View>
              <View style={styles.heroBadge}>
                <View style={[styles.dot, { backgroundColor: paymentColor }]} />
                <Text style={styles.heroBadgeText}>{expense.paymentType}</Text>
              </View>
            </View>
          </View>

          <View style={styles.detailCard}>
            <DetailRow icon="briefcase-outline" label="Project Name" value={expense.project} />
            <DetailRow icon="calendar-outline" label="Expense Date" value={`${formatDisplayDate(expense.date)} (${expense.date})`} />
            <DetailRow icon="person-outline" label="Paid By" value={expense.paidBy} />
            {expense.paidByConsolidated ? (
              <DetailRow icon="people-circle-outline" label="Consolidated Paid By" value={expense.paidByConsolidated} />
            ) : null}
            <DetailRow icon="people-outline" label="Paid For" value={expense.paidFor} />
            {expense.vendor ? <DetailRow icon="storefront-outline" label="Vendor / Payee" value={expense.vendor} /> : null}
            {expense.createdByName ? (
              <DetailRow icon="person-circle-outline" label="Created By" value={expense.createdByName} />
            ) : null}
            <DetailRow
              icon="document-text-outline"
              label="Description"
              value={expense.description || 'No description provided'}
              multiline
              last
            />
          </View>

          <View style={styles.detailCard}>
            <View style={styles.receiptHead}>
              <Text style={styles.sectionTitle}>Receipt Attachment</Text>
              {isRemoteReceipt ? (
                <Pressable onPress={openReceiptExternally} style={styles.openLinkBtn}>
                  <Ionicons name="open-outline" size={15} color="#5145C8" />
                  <Text style={styles.openLinkText}>Open URL</Text>
                </Pressable>
              ) : null}
            </View>

            {receiptSource ? (
              imageError ? (
                <View style={styles.receiptFallback}>
                  <Ionicons name="image-outline" size={28} color="#7D75CB" />
                  <Text style={styles.receiptFallbackTitle}>Preview unavailable</Text>
                  <Text style={styles.receiptFallbackText} numberOfLines={2}>
                    {receiptUrl}
                  </Text>
                  {isRemoteReceipt ? (
                    <Pressable onPress={openReceiptExternally} style={styles.retryBtn}>
                      <Text style={styles.retryText}>Open in Browser</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : (
                <Pressable onPress={() => setImageFullscreen(true)}>
                  <Image
                    source={receiptSource}
                    style={styles.receiptImage}
                    onError={() => setImageError(true)}
                  />
                  <Text style={styles.tapHint}>Tap receipt image to view full screen</Text>
                </Pressable>
              )
            ) : (
              <View style={styles.noReceiptBox}>
                <Ionicons name="receipt-outline" size={24} color="#9AA1B2" />
                <Text style={styles.noReceiptText}>No receipt uploaded for this expense</Text>
              </View>
            )}
          </View>

          {expense.createdAt || expense.updatedAt ? (
            <View style={styles.metaCard}>
              {expense.createdAt ? (
                <Text style={styles.metaText}>Created: {new Date(expense.createdAt).toLocaleString('en-IN')}</Text>
              ) : null}
              {expense.updatedAt ? (
                <Text style={styles.metaText}>Last updated: {new Date(expense.updatedAt).toLocaleString('en-IN')}</Text>
              ) : null}
            </View>
          ) : null}

          {canModify ? (
            <View style={styles.footerActions}>
              <Pressable
                onPress={() => {
                  onClose();
                  onEdit(expense);
                }}
                style={styles.primaryBtn}
              >
                <Ionicons name="create-outline" size={18} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Edit</Text>
              </Pressable>
              {onArchive ? (
                <Pressable
                  onPress={() => {
                    onClose();
                    onArchive(expense);
                  }}
                  style={styles.archiveBtn}
                >
                  <Ionicons name="archive-outline" size={18} color="#B45309" />
                  <Text style={styles.archiveBtnText}>Archive</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => {
                  onClose();
                  onDelete(expense);
                }}
                style={styles.deleteBtn}
              >
                <Ionicons name="trash-outline" size={18} color="#C81E1E" />
                <Text style={styles.deleteBtnText}>Delete</Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>

        <Modal visible={imageFullscreen} transparent animationType="fade" onRequestClose={() => setImageFullscreen(false)}>
          <View style={styles.fullscreenWrap}>
            <Pressable onPress={() => setImageFullscreen(false)} style={styles.fullscreenClose}>
              <Ionicons name="close" size={26} color="#FFFFFF" />
            </Pressable>
            {receiptSource ? <Image source={receiptSource} style={styles.fullscreenImage} resizeMode="contain" /> : null}
          </View>
        </Modal>
      </SafeAreaView>
    </Modal>
  );
}

function DetailRow({
  icon,
  label,
  value,
  multiline,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  multiline?: boolean;
  last?: boolean;
}) {
  return (
    <View style={[styles.detailRow, !last && styles.detailBorder]}>
      <View style={styles.detailIcon}>
        <Ionicons name={icon} size={18} color="#5145C8" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text style={[styles.detailValue, multiline && styles.detailMultiline]}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F5F6FB' },
  header: {
    minHeight: 64,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E9ECF5',
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#F2F1FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#211F3D', fontSize: 17, fontWeight: '800' },
  headerSubtitle: { color: '#8E94A8', fontSize: 12, marginTop: 1 },
  editHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F0EEFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  editHeaderText: { color: '#5145C8', fontSize: 13, fontWeight: '800' },
  content: { padding: 16, paddingBottom: 32 },
  heroCard: {
    backgroundColor: '#2E2873',
    borderRadius: 20,
    padding: 20,
    marginBottom: 14,
  },
  heroLabel: { color: '#C6C1FC', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  heroAmount: { color: '#FFFFFF', fontSize: 32, fontWeight: '900', marginTop: 6 },
  heroBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  heroBadgeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  detailCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E9ECF5',
    marginBottom: 14,
  },
  detailRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12 },
  detailBorder: { borderBottomWidth: 1, borderBottomColor: '#F2F3F8' },
  detailIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F4F2FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  detailLabel: { color: '#8A91A6', fontSize: 11, fontWeight: '700' },
  detailValue: { color: '#211F3D', fontSize: 14, fontWeight: '700', marginTop: 3 },
  detailMultiline: { lineHeight: 20, fontWeight: '500', color: '#454962' },
  receiptHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  sectionTitle: { color: '#211F3D', fontSize: 15, fontWeight: '800' },
  openLinkBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  openLinkText: { color: '#5145C8', fontSize: 12, fontWeight: '800' },
  receiptImage: { width: '100%', height: 240, borderRadius: 12, backgroundColor: '#F5F6FB', resizeMode: 'contain' },
  tapHint: { color: '#8A91A6', fontSize: 11, textAlign: 'center', marginTop: 8 },
  receiptFallback: { alignItems: 'center', paddingVertical: 18, gap: 6 },
  receiptFallbackTitle: { color: '#211F3D', fontSize: 14, fontWeight: '700' },
  receiptFallbackText: { color: '#8A91A6', fontSize: 11, textAlign: 'center' },
  retryBtn: { marginTop: 6, backgroundColor: '#F0EEFF', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  retryText: { color: '#5145C8', fontSize: 12, fontWeight: '800' },
  noReceiptBox: { alignItems: 'center', paddingVertical: 20, gap: 6 },
  noReceiptText: { color: '#8A91A6', fontSize: 12, fontWeight: '600' },
  metaCard: { paddingHorizontal: 4, marginBottom: 16, gap: 4 },
  metaText: { color: '#8E94A8', fontSize: 11 },
  footerActions: { flexDirection: 'row', gap: 10 },
  primaryBtn: {
    flex: 2,
    minHeight: 48,
    backgroundColor: '#5145C8',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  archiveBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  archiveBtnText: { color: '#B45309', fontSize: 13, fontWeight: '800' },
  deleteBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: '#FFF1F0',
    borderWidth: 1,
    borderColor: '#F5CBC8',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  deleteBtnText: { color: '#C81E1E', fontSize: 14, fontWeight: '800' },
  fullscreenWrap: { flex: 1, backgroundColor: 'rgba(10,10,20,0.95)', justifyContent: 'center', alignItems: 'center' },
  fullscreenClose: { position: 'absolute', top: 48, right: 20, zIndex: 10, padding: 10, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 24 },
  fullscreenImage: { width: '94%', height: '82%' },
});
