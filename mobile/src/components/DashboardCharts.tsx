import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { CATEGORY_ICONS, PAYMENT_COLORS, formatMoney, formatMoneyExact } from '../constants';
import type { DashboardData, TrendGranularity, UserFilterScope } from '../types';
import { EmptyState, Panel } from './Common';

const DONUT_PALETTE = ['#5145C8', '#16A34A', '#D97706', '#0D9488', '#64748B', '#2563EB', '#9333EA'];
const USER_COLORS = ['#5145C8', '#0D9488', '#2563EB', '#D97706', '#16A34A', '#9333EA'];

function compactMoney(val: number): string {
  if (val >= 10000000) return `₹${(val / 10000000).toFixed(1)}Cr`;
  if (val >= 100000) return `₹${(val / 100000).toFixed(1)}L`;
  if (val >= 1000) return `₹${(val / 1000).toFixed(1)}k`;
  return `₹${Math.round(val)}`;
}

export function ProjectBarChartPanel({
  byProject,
  selectedProject,
  onSelectProject,
}: {
  byProject: DashboardData['byProject'];
  selectedProject: string;
  onSelectProject: (project: string) => void;
}) {
  const maxProjectTotal = useMemo(
    () => byProject.reduce((max, p) => Math.max(max, p.total), 0),
    [byProject],
  );

  return (
    <Panel
      title="Project-Wise Expense Analysis"
      subtitle="Tap any project bar to filter the entire dashboard"
      action={`${byProject.length} project${byProject.length === 1 ? '' : 's'}`}
    >
      {byProject.length ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.vBarRow}>
            {byProject.slice(0, 8).map((item) => {
              const barHeight = maxProjectTotal > 0 ? Math.max(12, Math.round((item.total / maxProjectTotal) * 110)) : 12;
              const isSelected = selectedProject === item.project;
              return (
                <Pressable
                  key={item.project}
                  onPress={() => onSelectProject(item.project)}
                  style={styles.vBarItem}
                >
                  <Text style={styles.vBarTop}>{compactMoney(item.total)}</Text>
                  <View style={styles.vBarTrack}>
                    <View
                      style={[
                        styles.vBarFill,
                        { height: barHeight, backgroundColor: isSelected ? '#14805C' : '#5145C8' },
                      ]}
                    />
                  </View>
                  <Text style={[styles.vBarLabel, isSelected && { color: '#14805C' }]} numberOfLines={2}>
                    {item.project}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.divider} />

          {byProject.slice(0, 8).map((item) => {
            const active = selectedProject === item.project;
            return (
              <Pressable
                key={item.project}
                onPress={() => onSelectProject(item.project)}
                style={[styles.summaryRow, active && styles.summaryRowActive]}
              >
                <View style={styles.summaryTop}>
                  <Text style={[styles.summaryName, active && styles.summaryNameActive]} numberOfLines={1}>
                    {item.project}
                  </Text>
                  <Text style={styles.summaryAmount}>{formatMoneyExact(item.total)}</Text>
                </View>
                <View style={styles.hBarTrack}>
                  <View style={[styles.hBarFill, { width: `${Math.max(3, item.percentage)}%` }]} />
                </View>
                <View style={styles.summaryMetaRow}>
                  <Text style={styles.summaryMeta}>
                    {item.count} txn{item.count === 1 ? '' : 's'} · Avg {formatMoney(item.average)}
                  </Text>
                  <Text style={styles.summaryPct}>{item.percentage.toFixed(1)}% of total</Text>
                </View>
              </Pressable>
            );
          })}
        </>
      ) : (
        <EmptyState title="No matching project spending" text="Adjust your filters to view project totals." />
      )}
    </Panel>
  );
}

export function UserAnalysisPanel({
  dashboard,
  activeScope,
  selectedUsername,
  onSelectUser,
}: {
  dashboard: DashboardData;
  activeScope: UserFilterScope;
  selectedUsername: string;
  onSelectUser: (scope: UserFilterScope, value: string) => void;
}) {
  const [viewScope, setViewScope] = useState<UserFilterScope>(activeScope);

  const rows = useMemo(() => {
    if (viewScope === 'consolidated') return dashboard.byConsolidatedUser;
    if (viewScope === 'createdBy') return dashboard.byCreatedBy;
    return dashboard.byUser;
  }, [viewScope, dashboard]);

  const maxUserTotal = useMemo(() => rows.reduce((m, r) => Math.max(m, r.total), 0), [rows]);

  return (
    <Panel
      title="User-Wise Expense Analysis"
      subtitle="Distinguishes Paid By, Consolidated Paid By, and Created By"
      action={`${rows.length} user${rows.length === 1 ? '' : 's'}`}
    >
      <View style={styles.tabRow}>
        {(
          [
            { key: 'paidBy', label: 'Paid By' },
            { key: 'consolidated', label: 'Consolidated' },
            { key: 'createdBy', label: 'Created By' },
          ] as const
        ).map((tab) => {
          const active = viewScope === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setViewScope(tab.key)}
              style={[styles.tabPill, active && styles.tabPillActive]}
            >
              <Text style={[styles.tabPillText, active && styles.tabPillTextActive]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {rows.length ? (
        rows.slice(0, 8).map((item, idx) => {
          const filterVal = viewScope === 'createdBy' ? String(item.userId ?? item.username) : item.username;
          const active = activeScope === viewScope && selectedUsername === filterVal;
          const color = USER_COLORS[idx % USER_COLORS.length];
          const barWidth = maxUserTotal > 0 ? Math.max(4, (item.total / maxUserTotal) * 100) : 0;

          return (
            <Pressable
              key={`${viewScope}-${filterVal}`}
              onPress={() => onSelectUser(viewScope, filterVal)}
              style={[styles.summaryRow, active && styles.summaryRowActive]}
            >
              <View style={styles.summaryTop}>
                <View style={styles.userTitleWrap}>
                  <View style={[styles.userDot, { backgroundColor: color }]} />
                  <Text style={[styles.summaryName, active && styles.summaryNameActive]} numberOfLines={1}>
                    {item.username}
                  </Text>
                </View>
                <Text style={styles.summaryAmount}>{formatMoneyExact(item.total)}</Text>
              </View>
              <View style={styles.hBarTrack}>
                <View style={[styles.hBarFill, { width: `${barWidth}%`, backgroundColor: color }]} />
              </View>
              <View style={styles.summaryMetaRow}>
                <Text style={styles.summaryMeta}>
                  {item.count} txn{item.count === 1 ? '' : 's'} · Avg {formatMoney(item.average)}
                </Text>
                <Text style={styles.summaryPct}>{item.percentage.toFixed(1)}% contribution</Text>
              </View>
            </Pressable>
          );
        })
      ) : (
        <EmptyState
          title="No user data in this dimension"
          text={
            viewScope === 'createdBy'
              ? 'Authenticated submitter data appears for records created inside PULSE.'
              : viewScope === 'consolidated'
                ? 'Consolidated Paid By appears for imported Excel records with consolidated names.'
                : 'No Paid By records match the active filters.'
          }
        />
      )}
    </Panel>
  );
}

export function DateTrendPanel({
  dateTrend,
  selectedGranularity,
  onChangeGranularity,
}: {
  dateTrend: DashboardData['dateTrend'];
  selectedGranularity: TrendGranularity;
  onChangeGranularity: (g: TrendGranularity) => void;
}) {
  const [selectedBucket, setSelectedBucket] = useState<string | null>(null);
  const points = dateTrend.points;
  const maxPoint = useMemo(() => points.reduce((m, p) => Math.max(m, p.total), 0), [points]);
  const activePoint = points.find((p) => p.bucket === selectedBucket) || points[points.length - 1] || null;

  return (
    <Panel
      title="Date-Wise Expense Trend"
      subtitle={`Viewing ${dateTrend.granularity} spending across active date range`}
      action={`${points.length} period${points.length === 1 ? '' : 's'}`}
    >
      <View style={styles.tabRow}>
        {(
          [
            { key: 'auto', label: 'Auto' },
            { key: 'daily', label: 'Daily' },
            { key: 'weekly', label: 'Weekly' },
            { key: 'monthly', label: 'Monthly' },
          ] as const
        ).map((item) => {
          const active = selectedGranularity === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => onChangeGranularity(item.key)}
              style={[styles.tabPill, active && styles.tabPillActive]}
            >
              <Text style={[styles.tabPillText, active && styles.tabPillTextActive]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {points.length ? (
        <>
          {activePoint ? (
            <View style={styles.trendCallout}>
              <Text style={styles.trendCalloutLabel}>{activePoint.label}</Text>
              <Text style={styles.trendCalloutVal}>
                {formatMoneyExact(activePoint.total)} ({activePoint.count} txn{activePoint.count === 1 ? '' : 's'})
              </Text>
            </View>
          ) : null}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.vBarRow}>
            {points.map((pt) => {
              const barHeight = maxPoint > 0 ? Math.max(10, Math.round((pt.total / maxPoint) * 112)) : 10;
              const isHighlighted = activePoint?.bucket === pt.bucket;
              return (
                <Pressable
                  key={pt.bucket}
                  onPress={() => setSelectedBucket(pt.bucket)}
                  style={styles.vBarItem}
                >
                  <Text style={styles.vBarTop}>{compactMoney(pt.total)}</Text>
                  <View style={styles.vBarTrack}>
                    <View
                      style={[
                        styles.vBarFill,
                        { height: barHeight, backgroundColor: isHighlighted ? '#D97706' : '#2563EB' },
                      ]}
                    />
                  </View>
                  <Text style={[styles.vBarLabel, isHighlighted && { color: '#B45309' }]} numberOfLines={2}>
                    {pt.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </>
      ) : (
        <EmptyState title="No trend data" text="Try widening the date range or resetting filters." />
      )}
    </Panel>
  );
}

export function PaymentDonutPanel({
  byPaymentType,
  totalExpenses,
}: {
  byPaymentType: DashboardData['byPaymentType'];
  totalExpenses: number;
}) {
  const [focusedType, setFocusedType] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const bucketOrder = ['UPI', 'CASH', 'Card', 'Bank Transfer', 'Other'];
    const map = new Map<string, { type: string; total: number; count: number }>();
    for (const b of bucketOrder) {
      map.set(b, { type: b, total: 0, count: 0 });
    }
    for (const item of byPaymentType) {
      const lower = item.type.toLowerCase();
      let target = 'Other';
      if (lower === 'upi') target = 'UPI';
      else if (lower === 'cash') target = 'CASH';
      else if (lower.includes('card')) target = 'Card';
      else if (lower === 'bank transfer') target = 'Bank Transfer';

      const entry = map.get(target)!;
      entry.total += item.total;
      entry.count += item.count;
    }
    return bucketOrder
      .map((name, idx) => {
        const row = map.get(name)!;
        return {
          ...row,
          percentage: totalExpenses > 0 ? (row.total / totalExpenses) * 100 : 0,
          color: PAYMENT_COLORS[name] || DONUT_PALETTE[idx % DONUT_PALETTE.length],
        };
      })
      .filter((r) => r.total > 0 || byPaymentType.length === 0 || ['UPI', 'CASH', 'Card', 'Bank Transfer', 'Other'].includes(r.type));
  }, [byPaymentType, totalExpenses]);

  const activeSlices = useMemo(() => grouped.filter((g) => g.total > 0), [grouped]);
  const size = 156;
  const strokeWidth = 24;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;
  const focusedItem = activeSlices.find((s) => s.type === focusedType) || null;

  return (
    <Panel title="Payment Type Analysis" subtitle="Interactive breakdown by payment mode">
      <View style={styles.donutWrap}>
        <View style={styles.donutChartBox}>
          <Svg width={size} height={size}>
            <G rotation="-90" origin={`${size / 2}, ${size / 2}`}>
              <Circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                stroke="#F0F1F8"
                strokeWidth={strokeWidth}
                fill="transparent"
              />
              {activeSlices.map((slice) => {
                const dash = totalExpenses > 0 ? (slice.total / totalExpenses) * circumference : 0;
                const offset = -cumulativeOffset;
                cumulativeOffset += dash;
                return (
                  <Circle
                    key={slice.type}
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    stroke={slice.color}
                    strokeWidth={focusedType === slice.type ? strokeWidth + 4 : strokeWidth}
                    strokeDasharray={`${dash} ${circumference}`}
                    strokeDashoffset={offset}
                    fill="transparent"
                    onPress={() => setFocusedType((cur) => (cur === slice.type ? null : slice.type))}
                  />
                );
              })}
            </G>
          </Svg>
          <View style={styles.donutCenter} pointerEvents="none">
            <Text style={styles.donutCenterLabel}>{focusedItem ? focusedItem.type : 'TOTAL'}</Text>
            <Text style={styles.donutCenterValue} numberOfLines={1} adjustsFontSizeToFit>
              {compactMoney(focusedItem ? focusedItem.total : totalExpenses)}
            </Text>
            {focusedItem ? (
              <Text style={styles.donutCenterPct}>{focusedItem.percentage.toFixed(1)}%</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.donutLegend}>
          {grouped.map((row) => {
            const selected = focusedType === row.type;
            return (
              <Pressable
                key={row.type}
                onPress={() => setFocusedType((cur) => (cur === row.type ? null : row.type))}
                style={[styles.legendRow, selected && styles.legendRowActive]}
              >
                <View style={styles.legendLeft}>
                  <View style={[styles.legendDot, { backgroundColor: row.color }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.legendName}>{row.type}</Text>
                    <Text style={styles.legendSub}>
                      {row.count} txn{row.count === 1 ? '' : 's'} · {row.percentage.toFixed(1)}%
                    </Text>
                  </View>
                </View>
                <Text style={styles.legendAmount}>{formatMoney(row.total)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </Panel>
  );
}

export function CategoryBreakdownPanel({ byCategory }: { byCategory: DashboardData['byCategory'] }) {
  return (
    <Panel
      title="Category-Wise Expense Analysis"
      subtitle="Spending and transaction counts by expense category"
      action={`${byCategory.length} categories`}
    >
      {byCategory.length ? (
        byCategory.map((item) => {
          const icon = CATEGORY_ICONS[item.category] || 'pricetag-outline';
          return (
            <View key={item.category} style={styles.summaryRow}>
              <View style={styles.summaryTop}>
                <View style={styles.userTitleWrap}>
                  <Ionicons name={icon} size={15} color="#5145C8" />
                  <Text style={styles.summaryName} numberOfLines={1}>
                    {item.category}
                  </Text>
                </View>
                <Text style={styles.summaryAmount}>{formatMoneyExact(item.total)}</Text>
              </View>
              <View style={styles.hBarTrack}>
                <View style={[styles.hBarFill, { width: `${Math.max(3, item.percentage)}%`, backgroundColor: '#0D9488' }]} />
              </View>
              <View style={styles.summaryMetaRow}>
                <Text style={styles.summaryMeta}>
                  {item.count} transaction{item.count === 1 ? '' : 's'} · Avg {formatMoney(item.average)}
                </Text>
                <Text style={styles.summaryPct}>{item.percentage.toFixed(1)}%</Text>
              </View>
            </View>
          );
        })
      ) : (
        <EmptyState title="No category expenses" text="Category totals appear once transactions match your filter." />
      )}
    </Panel>
  );
}

const styles = StyleSheet.create({
  vBarRow: { gap: 12, paddingVertical: 8, paddingHorizontal: 2, alignItems: 'flex-end' },
  vBarItem: { width: 64, alignItems: 'center' },
  vBarTop: { color: '#393B54', fontSize: 10, fontWeight: '800', marginBottom: 6 },
  vBarTrack: {
    width: 28,
    height: 116,
    borderRadius: 10,
    backgroundColor: '#F3F4FA',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  vBarFill: { width: '100%', borderRadius: 10 },
  vBarLabel: { color: '#61677E', fontSize: 10, fontWeight: '700', textAlign: 'center', marginTop: 6, minHeight: 26 },
  divider: { height: 1, backgroundColor: '#F1F2F8', marginVertical: 10 },
  summaryRow: { marginBottom: 12, padding: 8, borderRadius: 12 },
  summaryRowActive: { backgroundColor: '#F3F1FF', borderWidth: 1, borderColor: '#D6D1FB' },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  summaryName: { color: '#2B2D47', fontSize: 13, fontWeight: '800', flex: 1 },
  summaryNameActive: { color: '#5145C8' },
  summaryAmount: { color: '#211F3D', fontSize: 13, fontWeight: '900' },
  hBarTrack: { height: 7, backgroundColor: '#F0EFF8', borderRadius: 6, marginTop: 7, overflow: 'hidden' },
  hBarFill: { height: 7, backgroundColor: '#5145C8', borderRadius: 6 },
  summaryMetaRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 5 },
  summaryMeta: { color: '#7D8398', fontSize: 11 },
  summaryPct: { color: '#5145C8', fontSize: 11, fontWeight: '800' },
  tabRow: { flexDirection: 'row', gap: 6, marginBottom: 12, flexWrap: 'wrap' },
  tabPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: '#F2F3F9' },
  tabPillActive: { backgroundColor: '#5145C8' },
  tabPillText: { color: '#555B73', fontSize: 11, fontWeight: '700' },
  tabPillTextActive: { color: '#FFFFFF', fontWeight: '800' },
  userTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 },
  userDot: { width: 9, height: 9, borderRadius: 5 },
  trendCallout: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFF8EB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  trendCalloutLabel: { color: '#92400E', fontSize: 12, fontWeight: '800' },
  trendCalloutVal: { color: '#78350F', fontSize: 12, fontWeight: '900' },
  donutWrap: { gap: 16 },
  donutChartBox: { alignItems: 'center', justifyContent: 'center', alignSelf: 'center', position: 'relative' },
  donutCenter: { position: 'absolute', alignItems: 'center', justifyContent: 'center', width: 92 },
  donutCenterLabel: { color: '#7D8398', fontSize: 10, fontWeight: '800' },
  donutCenterValue: { color: '#211F3D', fontSize: 15, fontWeight: '900', marginTop: 2 },
  donutCenterPct: { color: '#5145C8', fontSize: 11, fontWeight: '800', marginTop: 1 },
  donutLegend: { gap: 6 },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: '#F8F9FD',
  },
  legendRowActive: { backgroundColor: '#F0EEFF', borderWidth: 1, borderColor: '#D6D1FB' },
  legendLeft: { flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendName: { color: '#2B2D47', fontSize: 13, fontWeight: '800' },
  legendSub: { color: '#7D8398', fontSize: 11, marginTop: 1 },
  legendAmount: { color: '#211F3D', fontSize: 13, fontWeight: '900' },
});
