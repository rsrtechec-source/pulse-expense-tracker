import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  QUICK_DATE_PRESETS,
  type QuickDatePreset,
  formatDmyDate,
  formatMonthLabel,
  getMonthDateRange,
  getQuickDateRange,
} from '../constants';
import type { DashboardData, UserFilterScope } from '../types';
import { DatePickerModal } from './DatePickerModal';
import { SearchablePickerModal, type SearchableOption } from './SearchablePickerModal';

export type DashboardDraftFilters = {
  projectName: string;
  userScope: UserFilterScope;
  username: string; // Stores Paid By / Consolidated name / Created By user ID depending on userScope
  category: string;
  paymentType: string;
  vendor: string;
  month: string; // YYYY-MM or 'All Months'
  startDate: string;
  endDate: string;
};

export const DEFAULT_DASHBOARD_FILTERS: DashboardDraftFilters = {
  projectName: 'All Projects',
  userScope: 'paidBy',
  username: 'All Users',
  category: 'All Categories',
  paymentType: 'All Payment Modes',
  vendor: 'All Vendors',
  month: 'All Months',
  startDate: '',
  endDate: '',
};

export function DashboardFiltersBar({
  draft,
  applied,
  filterOptions,
  loading,
  onDraftChange,
  onApply,
  onReset,
}: {
  draft: DashboardDraftFilters;
  applied: DashboardDraftFilters;
  filterOptions: DashboardData['filterOptions'];
  loading: boolean;
  onDraftChange: (next: DashboardDraftFilters) => void;
  onApply: () => void;
  onReset: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [userPickerOpen, setUserPickerOpen] = useState(false);
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [paymentPickerOpen, setPaymentPickerOpen] = useState(false);
  const [vendorPickerOpen, setVendorPickerOpen] = useState(false);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [datePickerTarget, setDatePickerTarget] = useState<'start' | 'end' | null>(null);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (applied.projectName !== 'All Projects') count += 1;
    if (applied.username !== 'All Users') count += 1;
    if (applied.category !== 'All Categories') count += 1;
    if (applied.paymentType !== 'All Payment Modes') count += 1;
    if (applied.vendor !== 'All Vendors') count += 1;
    if (applied.startDate || applied.endDate) count += 1;
    return count;
  }, [applied]);

  const projectOptions: SearchableOption[] = useMemo(
    () => [
      { label: 'All Projects', value: 'All Projects' },
      ...filterOptions.projects.map((p) => ({ label: p, value: p })),
    ],
    [filterOptions.projects],
  );

  const categoryOptions: SearchableOption[] = useMemo(
    () => [
      { label: 'All Categories', value: 'All Categories' },
      ...(filterOptions.categories || []).map((c) => ({ label: c, value: c })),
    ],
    [filterOptions.categories],
  );

  const paymentOptions: SearchableOption[] = useMemo(
    () => [
      { label: 'All Payment Modes', value: 'All Payment Modes' },
      ...(filterOptions.paymentTypes || []).map((m) => ({ label: m, value: m })),
    ],
    [filterOptions.paymentTypes],
  );

  const vendorOptions: SearchableOption[] = useMemo(
    () => [
      { label: 'All Vendors', value: 'All Vendors' },
      ...(filterOptions.vendors || []).map((v) => ({ label: v, value: v })),
    ],
    [filterOptions.vendors],
  );

  const monthOptions: SearchableOption[] = useMemo(
    () => [
      { label: 'All Months', value: 'All Months' },
      ...(filterOptions.months || []).map((m) => ({
        label: formatMonthLabel(m),
        value: m,
        subtitle: m,
      })),
    ],
    [filterOptions.months],
  );

  const userOptions: SearchableOption[] = useMemo(() => {
    if (draft.userScope === 'consolidated') {
      return [
        { label: 'All Users', value: 'All Users' },
        ...filterOptions.consolidatedUsers.map((u) => ({
          label: u,
          value: u,
          subtitle: 'Consolidated Paid By',
        })),
      ];
    }
    if (draft.userScope === 'createdBy') {
      return [
        { label: 'All Users', value: 'All Users' },
        ...filterOptions.createdByUsers.map((u) => ({
          label: u.name,
          value: String(u.id),
          subtitle: 'Authenticated Submitter',
        })),
      ];
    }
    return [
      { label: 'All Users', value: 'All Users' },
      ...filterOptions.paidByUsers.map((u) => ({
        label: u,
        value: u,
        subtitle: 'Paid By (Legacy / Payer)',
      })),
    ];
  }, [draft.userScope, filterOptions]);

  const selectedUserLabel = useMemo(() => {
    if (draft.username === 'All Users') return 'All Users';
    if (draft.userScope === 'createdBy') {
      return filterOptions.createdByUsers.find((u) => String(u.id) === draft.username)?.name || draft.username;
    }
    return draft.username;
  }, [draft.username, draft.userScope, filterOptions.createdByUsers]);

  const handleQuickPreset = (preset: QuickDatePreset) => {
    const range = getQuickDateRange(preset);
    onDraftChange({
      ...draft,
      month: 'All Months',
      startDate: range.startDate,
      endDate: range.endDate,
    });
  };

  const handleMonthSelect = (monthKey: string) => {
    if (monthKey === 'All Months') {
      onDraftChange({ ...draft, month: 'All Months', startDate: '', endDate: '' });
      return;
    }
    const range = getMonthDateRange(monthKey);
    onDraftChange({
      ...draft,
      month: monthKey,
      startDate: range.startDate,
      endDate: range.endDate,
    });
  };

  const handleDateSelect = (selected: string) => {
    if (datePickerTarget === 'start') {
      if (selected && draft.endDate && selected > draft.endDate) {
        Alert.alert('Invalid date range', 'Start date must not be later than end date.');
        return;
      }
      onDraftChange({ ...draft, month: 'All Months', startDate: selected });
    } else if (datePickerTarget === 'end') {
      if (selected && draft.startDate && selected < draft.startDate) {
        Alert.alert('Invalid date range', 'End date must not be earlier than start date.');
        return;
      }
      onDraftChange({ ...draft, month: 'All Months', endDate: selected });
    }
  };

  const handleApplyPress = () => {
    if (draft.startDate && draft.endDate && draft.startDate > draft.endDate) {
      Alert.alert('Invalid date range', 'Start date must not be later than end date.');
      return;
    }
    onApply();
  };

  return (
    <View style={styles.card}>
      <Pressable onPress={() => setExpanded((v) => !v)} style={styles.cardHeader}>
        <View style={styles.headerLeft}>
          <View style={styles.filterIcon}>
            <Ionicons name="options-outline" size={18} color="#5145C8" />
          </View>
          <View>
            <Text style={styles.cardTitle}>Dashboard Filters</Text>
            <Text style={styles.cardSub}>
              {activeFilterCount > 0
                ? `${activeFilterCount} active filter${activeFilterCount === 1 ? '' : 's'} applied`
                : 'Showing All Projects · All Users · All Time'}
            </Text>
          </View>
        </View>
        <View style={styles.headerRight}>
          {activeFilterCount > 0 ? (
            <View style={styles.activeBadge}>
              <Text style={styles.activeBadgeText}>{activeFilterCount}</Text>
            </View>
          ) : null}
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color="#6E748B" />
        </View>
      </Pressable>

      {expanded ? (
        <View style={styles.body}>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>PROJECT NAME</Text>
            <Pressable onPress={() => setProjectPickerOpen(true)} style={styles.selectBox}>
              <Ionicons name="briefcase-outline" size={17} color="#5145C8" />
              <Text style={styles.selectText} numberOfLines={1}>
                {draft.projectName}
              </Text>
              <Ionicons name="chevron-down" size={17} color="#747B90" />
            </Pressable>
          </View>

          <View style={styles.fieldGroup}>
            <View style={styles.userLabelRow}>
              <Text style={styles.label}>USERNAME</Text>
              <View style={styles.scopeTabs}>
                {(
                  [
                    { key: 'paidBy', label: 'Paid By' },
                    { key: 'consolidated', label: 'Consolidated' },
                    { key: 'createdBy', label: 'Created By' },
                  ] as const
                ).map((item) => {
                  const active = draft.userScope === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() =>
                        onDraftChange({ ...draft, userScope: item.key, username: 'All Users' })
                      }
                      style={[styles.scopeChip, active && styles.scopeChipActive]}
                    >
                      <Text style={[styles.scopeText, active && styles.scopeTextActive]}>{item.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <Pressable onPress={() => setUserPickerOpen(true)} style={styles.selectBox}>
              <Ionicons name="person-outline" size={17} color="#5145C8" />
              <Text style={styles.selectText} numberOfLines={1}>
                {selectedUserLabel}
              </Text>
              <Ionicons name="chevron-down" size={17} color="#747B90" />
            </Pressable>
          </View>

          <View style={styles.dateRow}>
            <View style={{ flex: 1, marginBottom: 12 }}>
              <Text style={styles.label}>CATEGORY</Text>
              <Pressable onPress={() => setCategoryPickerOpen(true)} style={styles.selectBox}>
                <Ionicons name="pricetag-outline" size={16} color="#5145C8" />
                <Text style={styles.selectText} numberOfLines={1}>
                  {draft.category}
                </Text>
                <Ionicons name="chevron-down" size={16} color="#747B90" />
              </Pressable>
            </View>
            <View style={{ flex: 1, marginBottom: 12 }}>
              <Text style={styles.label}>PAYMENT MODE</Text>
              <Pressable onPress={() => setPaymentPickerOpen(true)} style={styles.selectBox}>
                <Ionicons name="card-outline" size={16} color="#5145C8" />
                <Text style={styles.selectText} numberOfLines={1}>
                  {draft.paymentType}
                </Text>
                <Ionicons name="chevron-down" size={16} color="#747B90" />
              </Pressable>
            </View>
          </View>

          <View style={styles.dateRow}>
            <View style={{ flex: 1, marginBottom: 12 }}>
              <Text style={styles.label}>VENDOR / PAYEE</Text>
              <Pressable onPress={() => setVendorPickerOpen(true)} style={styles.selectBox}>
                <Ionicons name="storefront-outline" size={16} color="#5145C8" />
                <Text style={styles.selectText} numberOfLines={1}>
                  {draft.vendor}
                </Text>
                <Ionicons name="chevron-down" size={16} color="#747B90" />
              </Pressable>
            </View>
            <View style={{ flex: 1, marginBottom: 12 }}>
              <Text style={styles.label}>MONTH</Text>
              <Pressable onPress={() => setMonthPickerOpen(true)} style={styles.selectBox}>
                <Ionicons name="calendar-number-outline" size={16} color="#5145C8" />
                <Text style={styles.selectText} numberOfLines={1}>
                  {draft.month === 'All Months' ? 'All Months' : formatMonthLabel(draft.month)}
                </Text>
                <Ionicons name="chevron-down" size={16} color="#747B90" />
              </Pressable>
            </View>
          </View>

          <View style={styles.dateRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>START DATE</Text>
              <Pressable onPress={() => setDatePickerTarget('start')} style={styles.selectBox}>
                <Ionicons name="calendar-outline" size={16} color="#5145C8" />
                <Text style={[styles.dateText, !draft.startDate && styles.placeholderText]} numberOfLines={1}>
                  {draft.startDate ? formatDmyDate(draft.startDate) : 'DD-MM-YYYY'}
                </Text>
              </Pressable>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>END DATE</Text>
              <Pressable onPress={() => setDatePickerTarget('end')} style={styles.selectBox}>
                <Ionicons name="calendar-outline" size={16} color="#5145C8" />
                <Text style={[styles.dateText, !draft.endDate && styles.placeholderText]} numberOfLines={1}>
                  {draft.endDate ? formatDmyDate(draft.endDate) : 'DD-MM-YYYY'}
                </Text>
              </Pressable>
            </View>
          </View>

          <Text style={[styles.label, { marginTop: 12, marginBottom: 7 }]}>QUICK DATE RANGE</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickList}>
            {QUICK_DATE_PRESETS.map((preset) => {
              const range = getQuickDateRange(preset);
              const isSelected =
                draft.startDate === range.startDate && draft.endDate === range.endDate;
              return (
                <Pressable
                  key={preset}
                  onPress={() => handleQuickPreset(preset)}
                  style={[styles.quickChip, isSelected && styles.quickChipActive]}
                >
                  <Text style={[styles.quickText, isSelected && styles.quickTextActive]}>{preset}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.actions}>
            <Pressable
              onPress={handleApplyPress}
              disabled={loading}
              style={[styles.applyBtn, loading && { opacity: 0.7 }]}
            >
              <Ionicons name="funnel-outline" size={16} color="#FFFFFF" />
              <Text style={styles.applyText}>{loading ? 'Applying...' : 'APPLY FILTER'}</Text>
            </Pressable>
            <Pressable onPress={onReset} disabled={loading} style={styles.resetBtn}>
              <Ionicons name="refresh-outline" size={16} color="#454962" />
              <Text style={styles.resetText}>RESET FILTER</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <SearchablePickerModal
        visible={projectPickerOpen}
        title="Select Project Name"
        placeholder="Search sites / projects..."
        options={projectOptions}
        value={draft.projectName}
        onSelect={(projectName) => onDraftChange({ ...draft, projectName })}
        onClose={() => setProjectPickerOpen(false)}
      />

      <SearchablePickerModal
        visible={userPickerOpen}
        title={
          draft.userScope === 'consolidated'
            ? 'Select Consolidated User'
            : draft.userScope === 'createdBy'
              ? 'Select Submitter (Created By)'
              : 'Select Paid By User'
        }
        placeholder="Search username..."
        options={userOptions}
        value={draft.username}
        onSelect={(username) => onDraftChange({ ...draft, username })}
        onClose={() => setUserPickerOpen(false)}
      />

      <SearchablePickerModal
        visible={categoryPickerOpen}
        title="Select Expense Category"
        placeholder="Search categories..."
        options={categoryOptions}
        value={draft.category}
        onSelect={(category) => onDraftChange({ ...draft, category })}
        onClose={() => setCategoryPickerOpen(false)}
      />

      <SearchablePickerModal
        visible={paymentPickerOpen}
        title="Select Payment Mode"
        placeholder="Search payment modes..."
        options={paymentOptions}
        value={draft.paymentType}
        onSelect={(paymentType) => onDraftChange({ ...draft, paymentType })}
        onClose={() => setPaymentPickerOpen(false)}
      />

      <SearchablePickerModal
        visible={vendorPickerOpen}
        title="Select Vendor / Payee"
        placeholder="Search vendor / payee..."
        options={vendorOptions}
        value={draft.vendor}
        onSelect={(vendor) => onDraftChange({ ...draft, vendor })}
        onClose={() => setVendorPickerOpen(false)}
      />

      <SearchablePickerModal
        visible={monthPickerOpen}
        title="Select Expense Month"
        placeholder="Search month..."
        options={monthOptions}
        value={draft.month}
        onSelect={handleMonthSelect}
        onClose={() => setMonthPickerOpen(false)}
      />

      <DatePickerModal
        visible={datePickerTarget !== null}
        title={datePickerTarget === 'start' ? 'Select Start Date' : 'Select End Date'}
        value={datePickerTarget === 'start' ? draft.startDate : draft.endDate}
        allowClear
        onSelect={handleDateSelect}
        onClose={() => setDatePickerTarget(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E5E8F4',
    padding: 15,
    marginBottom: 14,
    shadowColor: '#252058',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  filterIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#F0EEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { color: '#211F3D', fontSize: 15, fontWeight: '800' },
  cardSub: { color: '#7D8398', fontSize: 11, marginTop: 2 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  activeBadge: {
    backgroundColor: '#5145C8',
    borderRadius: 10,
    minWidth: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  activeBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  body: { marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: '#F1F2F8' },
  fieldGroup: { marginBottom: 12 },
  label: { color: '#6E748B', fontSize: 10, fontWeight: '800', letterSpacing: 0.8, marginBottom: 6 },
  userLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, flexWrap: 'wrap', gap: 6 },
  scopeTabs: { flexDirection: 'row', gap: 5 },
  scopeChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#F3F4F9',
  },
  scopeChipActive: { backgroundColor: '#5145C8' },
  scopeText: { color: '#61677E', fontSize: 10, fontWeight: '700' },
  scopeTextActive: { color: '#FFFFFF' },
  selectBox: {
    minHeight: 44,
    backgroundColor: '#F8F9FD',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCE0EC',
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectText: { flex: 1, color: '#211F3D', fontSize: 13, fontWeight: '700' },
  dateRow: { flexDirection: 'row', gap: 10 },
  dateText: { flex: 1, color: '#211F3D', fontSize: 13, fontWeight: '700' },
  placeholderText: { color: '#9AA1B2', fontWeight: '500' },
  quickList: { gap: 7, paddingRight: 8 },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: '#F3F4F9',
    borderWidth: 1,
    borderColor: '#E5E7F1',
  },
  quickChipActive: { backgroundColor: '#EEEAFE', borderColor: '#5145C8' },
  quickText: { color: '#555B73', fontSize: 11, fontWeight: '700' },
  quickTextActive: { color: '#5145C8', fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  applyBtn: {
    flex: 1.4,
    minHeight: 44,
    backgroundColor: '#5145C8',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  applyText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
  resetBtn: {
    flex: 1,
    minHeight: 44,
    backgroundColor: '#F1F2F8',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  resetText: { color: '#393B54', fontSize: 12, fontWeight: '800', letterSpacing: 0.3 },
});
