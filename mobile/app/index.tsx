import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import {
  api,
  canModifyExpense,
  clearAuthSession,
  getAuthToken,
  getAuthUser,
  hydrateClientConfig,
  setOnUnauthorized,
} from '../src/api';
import {
  connectWorkspaceSocket,
  disconnectWorkspaceSocket,
  reconnectWorkspaceSocketIfNeeded,
  type RealtimeStatus,
} from '../src/realtime';
import {
  CATEGORIES,
  PAYMENT_TYPES,
  SORT_OPTIONS,
  formatDisplayDate,
  formatMoney,
  formatMoneyExact,
} from '../src/constants';
import { computeDashboardData, filterAndSortExpenses } from '../src/utils/calculations';
import { exportExpensesCsv } from '../src/utils/exportCsv';
import type {
  AuthSession,
  DashboardData,
  DashboardFilterQuery,
  Expense,
  SortOrder,
  TrendGranularity,
  User,
  UserFilterScope,
} from '../src/types';
import {
  EmptyState,
  FeedbackBanner,
  FilterChip,
  NavButton,
  Panel,
  StatCard,
} from '../src/components/Common';
import { AuthScreen } from '../src/components/AuthScreen';
import {
  DEFAULT_DASHBOARD_FILTERS,
  DashboardFiltersBar,
  type DashboardDraftFilters,
} from '../src/components/DashboardFiltersBar';
import {
  CategoryBreakdownPanel,
  DateTrendPanel,
  PaymentDonutPanel,
  ProjectBarChartPanel,
  UserAnalysisPanel,
} from '../src/components/DashboardCharts';
import { ExpenseCard } from '../src/components/ExpenseCard';
import { ExpenseFormModal } from '../src/components/ExpenseFormModal';
import { ExpenseDetailModal } from '../src/components/ExpenseDetailModal';
import { ProjectDetailModal } from '../src/components/ProjectDetailModal';
import { PickerModal } from '../src/components/PickerModal';
import { DatePickerModal } from '../src/components/DatePickerModal';
import { SettingsView } from '../src/components/SettingsView';

type Tab = 'Dashboard' | 'All Expenses' | 'Projects' | 'Settings';

function buildDashboardQuery(
  filters: DashboardDraftFilters,
  granularity: TrendGranularity,
  txSearch: string,
  txSort: SortOrder,
): DashboardFilterQuery {
  const query: DashboardFilterQuery = {
    trendGranularity: granularity,
    sort: txSort,
  };
  if (filters.projectName !== 'All Projects') query.projectName = filters.projectName;
  if (filters.username !== 'All Users') {
    if (filters.userScope === 'consolidated') query.paidByGroup = filters.username;
    else if (filters.userScope === 'createdBy') query.createdBy = filters.username;
    else query.username = filters.username;
  }
  if (filters.category !== 'All Categories') query.category = filters.category;
  if (filters.paymentType !== 'All Payment Modes') query.paymentType = filters.paymentType;
  if (filters.vendor !== 'All Vendors') query.vendor = filters.vendor;
  if (filters.startDate) query.startDate = filters.startDate;
  if (filters.endDate) query.endDate = filters.endDate;
  if (txSearch.trim()) query.q = txSearch.trim();
  return query;
}

export default function HomeScreen() {
  const [configReady, setConfigReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(getAuthUser());
  const [authToken, setAuthToken] = useState<string | null>(getAuthToken());
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('disconnected');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const [items, setItems] = useState<Expense[]>([]);
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [tab, setTab] = useState<Tab>('Dashboard');
  const [loading, setLoading] = useState(true);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Dashboard filters
  const [draftFilters, setDraftFilters] = useState<DashboardDraftFilters>(DEFAULT_DASHBOARD_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<DashboardDraftFilters>(DEFAULT_DASHBOARD_FILTERS);
  const [trendGranularity, setTrendGranularity] = useState<TrendGranularity>('auto');
  const [dashTxSearch, setDashTxSearch] = useState('');
  const [dashTxSort, setDashTxSort] = useState<SortOrder>('newest');
  const [dashSortPickerOpen, setDashSortPickerOpen] = useState(false);
  const [dashTxLimit, setDashTxLimit] = useState(25);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [defaultProjectForForm, setDefaultProjectForForm] = useState<string | undefined>(undefined);
  const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);

  // All Expenses tab filters
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [paymentFilter, setPaymentFilter] = useState('All');
  const [onlyMine, setOnlyMine] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [sortPickerOpen, setSortPickerOpen] = useState(false);
  const [dateFilterTarget, setDateFilterTarget] = useState<'from' | 'to' | null>(null);

  const fetchDashboard = useCallback(
    async (
      filters: DashboardDraftFilters,
      granularity: TrendGranularity,
      txSearch: string,
      txSort: SortOrder,
      showSpinner = false,
    ) => {
      if (showSpinner) setDashboardLoading(true);
      try {
        const q = buildDashboardQuery(filters, granularity, txSearch, txSort);
        const data = await api.dashboard(q);
        setDashboardData(data);
        setError('');
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unable to load dashboard analytics.');
      } finally {
        setDashboardLoading(false);
      }
    },
    [],
  );

  const loadAllData = useCallback(
    async (
      showLoader = false,
      overrideFilters?: DashboardDraftFilters,
      overrideGranularity?: TrendGranularity,
    ) => {
      if (showLoader) setLoading(true);
      try {
        const cfg = await hydrateClientConfig();
        setAuthToken(cfg.token);
        setAuthUser(cfg.user);
        setConfigReady(true);

        if (!cfg.token) {
          setItems([]);
          setDashboardData(null);
          setError('');
          return;
        }

        const activeF = overrideFilters || appliedFilters;
        const activeG = overrideGranularity || trendGranularity;
        const query = buildDashboardQuery(activeF, activeG, dashTxSearch, dashTxSort);

        const [freshUser, rows, dash] = await Promise.all([
          api.me().catch(() => cfg.user),
          api.listExpenses(),
          api.dashboard(query),
        ]);
        if (freshUser) setAuthUser(freshUser);
        setItems(rows);
        setDashboardData(dash);
        setError('');
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unable to load expenses.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [appliedFilters, trendGranularity, dashTxSearch, dashTxSort],
  );

  useEffect(() => {
    setOnUnauthorized(() => {
      disconnectWorkspaceSocket();
      setAuthUser(null);
      setAuthToken(null);
      setItems([]);
      setDashboardData(null);
    });
    return () => setOnUnauthorized(null);
  }, []);

  useEffect(() => {
    loadAllData(true);
    // Initial hydration & fetch on mount only; filter updates trigger targeted fetchDashboard calls
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!authToken || !authUser) {
      disconnectWorkspaceSocket();
      setRealtimeStatus('disconnected');
      return;
    }
    const disconnect = connectWorkspaceSocket(authToken, {
      onStatusChange: setRealtimeStatus,
      onExpenseChanged: () => {
        loadAllData(false);
      },
    });
    return () => disconnect();
  }, [authToken, authUser?.id, loadAllData]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && getAuthUser()) {
        reconnectWorkspaceSocketIfNeeded();
        loadAllData(false);
      }
    });
    return () => subscription.remove();
  }, [loadAllData]);

  useEffect(() => {
    if (!successMsg) return;
    const timer = setTimeout(() => setSuccessMsg(''), 4500);
    return () => clearTimeout(timer);
  }, [successMsg]);

  // Fallback local computation before first server dashboard arrives
  const activeDashboard = useMemo(() => {
    if (dashboardData) return dashboardData;
    return computeDashboardData(
      items,
      buildDashboardQuery(appliedFilters, trendGranularity, dashTxSearch, dashTxSort),
    );
  }, [dashboardData, items, appliedFilters, trendGranularity, dashTxSearch, dashTxSort]);

  const unfilteredSummary = useMemo(() => computeDashboardData(items), [items]);

  const projects = useMemo(
    () => Array.from(new Set(items.map((e) => e.project).filter(Boolean))).sort(),
    [items],
  );

  const knownPayers = useMemo(
    () => Array.from(new Set(items.map((e) => e.paidBy).filter(Boolean))).sort(),
    [items],
  );

  const allCategories = useMemo(
    () => Array.from(new Set([...CATEGORIES, ...items.map((e) => e.category).filter(Boolean)])),
    [items],
  );

  const allPaymentTypes = useMemo(
    () => Array.from(new Set([...PAYMENT_TYPES, ...items.map((e) => e.paymentType).filter(Boolean)])),
    [items],
  );

  const filteredItems = useMemo(
    () =>
      filterAndSortExpenses(items, {
        search,
        project: projectFilter,
        category: categoryFilter,
        paymentType: paymentFilter,
        fromDate,
        toDate,
        createdById: onlyMine && authUser ? String(authUser.id) : undefined,
        sort: sortOrder,
      }),
    [items, search, projectFilter, categoryFilter, paymentFilter, fromDate, toDate, onlyMine, authUser, sortOrder],
  );

  const filteredTotal = useMemo(
    () => filteredItems.reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [filteredItems],
  );

  const hasActiveListFilters =
    search.trim() !== '' ||
    projectFilter !== 'All' ||
    categoryFilter !== 'All' ||
    paymentFilter !== 'All' ||
    onlyMine ||
    fromDate !== '' ||
    toDate !== '' ||
    sortOrder !== 'newest';

  const resetListFilters = () => {
    setSearch('');
    setProjectFilter('All');
    setCategoryFilter('All');
    setPaymentFilter('All');
    setOnlyMine(false);
    setFromDate('');
    setToDate('');
    setSortOrder('newest');
  };

  // Dashboard Filter Handlers
  const handleApplyDashboardFilters = async () => {
    setAppliedFilters(draftFilters);
    setDashTxLimit(25);
    await fetchDashboard(draftFilters, trendGranularity, dashTxSearch, dashTxSort, true);
  };

  const handleResetDashboardFilters = async () => {
    setDraftFilters(DEFAULT_DASHBOARD_FILTERS);
    setAppliedFilters(DEFAULT_DASHBOARD_FILTERS);
    setTrendGranularity('auto');
    setDashTxSearch('');
    setDashTxSort('newest');
    setDashTxLimit(25);
    await fetchDashboard(DEFAULT_DASHBOARD_FILTERS, 'auto', '', 'newest', true);
  };

  const handleChartSelectProject = async (project: string) => {
    const nextProject = appliedFilters.projectName === project ? 'All Projects' : project;
    const nextFilters = { ...appliedFilters, projectName: nextProject };
    setDraftFilters(nextFilters);
    setAppliedFilters(nextFilters);
    setDashTxLimit(25);
    await fetchDashboard(nextFilters, trendGranularity, dashTxSearch, dashTxSort, true);
  };

  const handleChartSelectUser = async (scope: UserFilterScope, value: string) => {
    const isToggleOff = appliedFilters.userScope === scope && appliedFilters.username === value;
    const nextFilters: DashboardDraftFilters = isToggleOff
      ? { ...appliedFilters, userScope: scope, username: 'All Users' }
      : { ...appliedFilters, userScope: scope, username: value };
    setDraftFilters(nextFilters);
    setAppliedFilters(nextFilters);
    setDashTxLimit(25);
    await fetchDashboard(nextFilters, trendGranularity, dashTxSearch, dashTxSort, true);
  };

  const handleTrendGranularityChange = async (granularity: TrendGranularity) => {
    setTrendGranularity(granularity);
    await fetchDashboard(appliedFilters, granularity, dashTxSearch, dashTxSort, true);
  };

  const handleDashTxSortChange = async (nextSort: SortOrder) => {
    setDashTxSort(nextSort);
    await fetchDashboard(appliedFilters, trendGranularity, dashTxSearch, nextSort, true);
  };

  const dashFilteredTransactions = useMemo(() => {
    const q = dashTxSearch.trim().toLowerCase();
    const base = activeDashboard.recentTransactions || [];
    if (!q) return base;
    return base.filter((e) =>
      [
        e.project,
        e.description,
        e.paidBy,
        e.paidByConsolidated || '',
        e.paidFor,
        e.vendor || '',
        e.createdByName || '',
        e.category,
        e.paymentType,
        e.date,
        String(e.amount),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [activeDashboard.recentTransactions, dashTxSearch]);

  const openCreate = (presetProject?: string) => {
    setEditing(null);
    setDefaultProjectForForm(presetProject);
    setFormOpen(true);
  };

  const openEdit = (expense: Expense) => {
    setEditing(expense);
    setDefaultProjectForForm(undefined);
    setFormOpen(true);
  };

  const handleSaved = async (mode: 'created' | 'updated', saved: Expense) => {
    setFormOpen(false);
    setEditing(null);
    setDefaultProjectForForm(undefined);
    await loadAllData(false);
    const syncNote = saved.sheetsSyncStatus === 'pending' ? ' Google Sheets sync pending retry.' : '';
    setSuccessMsg(
      mode === 'created'
        ? `Added ${formatMoney(saved.amount)} expense for ${saved.project}.${syncNote}`
        : `Updated ${saved.project} expense (${formatMoney(saved.amount)}).${syncNote}`,
    );
  };

  const executeArchiveExpense = async (expense: Expense) => {
    try {
      await api.archiveExpense(expense.id);
      await loadAllData(false);
      setSuccessMsg(`Archived ${expense.project} expense.`);
    } catch (e) {
      Alert.alert('Archive failed', e instanceof Error ? e.message : 'Unable to archive this expense.');
    }
  };

  const confirmArchiveExpense = (expense: Expense) => {
    const prompt = `Archive the ${formatMoney(Number(expense.amount))} expense for ${expense.project}? It will be hidden from active totals while preserving audit history.`;
    if (Platform.OS === 'web' && typeof globalThis.confirm === 'function') {
      if (globalThis.confirm(`Archive expense?\n\n${prompt}`)) {
        executeArchiveExpense(expense);
      }
      return;
    }
    Alert.alert('Archive expense?', prompt, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Archive', onPress: () => executeArchiveExpense(expense) },
    ]);
  };

  const executeDeleteExpense = async (expense: Expense) => {
    try {
      await api.deleteExpense(expense.id);
      await loadAllData(false);
      setSuccessMsg(`Deleted ${expense.project} expense.`);
    } catch (e) {
      Alert.alert('Delete failed', e instanceof Error ? e.message : 'Unable to delete this expense.');
    }
  };

  const confirmDeleteExpense = (expense: Expense) => {
    const prompt = `Permanently delete the ${formatMoney(Number(expense.amount))} expense for ${expense.project}?`;
    if (Platform.OS === 'web' && typeof globalThis.confirm === 'function') {
      if (globalThis.confirm(`Delete expense?\n\n${prompt}`)) {
        executeDeleteExpense(expense);
      }
      return;
    }
    Alert.alert('Delete expense?', prompt, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => executeDeleteExpense(expense),
      },
    ]);
  };

  const handleExportList = async (list: Expense[], label: string) => {
    try {
      await exportExpensesCsv(list, label);
    } catch (err) {
      Alert.alert('Export failed', err instanceof Error ? err.message : 'Unable to export CSV.');
    }
  };

  const refresh = () => {
    setRefreshing(true);
    loadAllData(false);
  };

  const handleAuthenticated = async (session: AuthSession) => {
    setAuthToken(session.token);
    setAuthUser(session.user);
    setProfileMenuOpen(false);
    setTab('Dashboard');
    await loadAllData(true);
  };

  const handleLogout = async () => {
    disconnectWorkspaceSocket();
    await clearAuthSession();
    setProfileMenuOpen(false);
    setAuthToken(null);
    setAuthUser(null);
    setItems([]);
    setDashboardData(null);
  };

  if (configReady && !authUser) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const currentSortLabel = SORT_OPTIONS.find((s) => s.value === sortOrder)?.label || 'Newest first';
  const currentDashSortLabel = SORT_OPTIONS.find((s) => s.value === dashTxSort)?.label || 'Newest first';
  const checkCanModify = (exp: Expense) => canModifyExpense(exp, authUser, 'server');
  const formattedRole = authUser?.role
    ? authUser.role.charAt(0).toUpperCase() + authUser.role.slice(1)
    : 'Employee';
  const accountStatusLabel = authUser?.active === false ? 'Disabled' : 'Active';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.headerWrap}>
        <LinearGradient
          colors={['#252058', '#4E42C4', '#7264E6']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.header}
        >
          <View style={styles.headerTop}>
            <View style={styles.brandRow}>
              <View style={styles.logo}>
                <Ionicons name="wallet" size={21} color="#5145C8" />
              </View>
              <View>
                <Text style={styles.brand}>EXPENSE TRACKER</Text>
                <View style={styles.liveRow}>
                  <View
                    style={[
                      styles.liveDot,
                      realtimeStatus === 'connected'
                        ? styles.liveDotOn
                        : realtimeStatus === 'connecting'
                          ? styles.liveDotWait
                          : styles.liveDotOff,
                    ]}
                  />
                  <Text style={styles.brandSub}>
                    {realtimeStatus === 'connected' ? 'LIVE SHARED WORKSPACE' : 'CONNECTING TO WORKSPACE'}
                  </Text>
                </View>
              </View>
            </View>
            <Pressable onPress={() => openCreate()} style={styles.headerAdd}>
              <Ionicons name="add" color="#252058" size={18} />
              <Text style={styles.headerAddText}>Add Expense</Text>
            </Pressable>
          </View>
        </LinearGradient>
      </View>

      {error && tab !== 'Settings' ? (
        <FeedbackBanner
          type="error"
          title="Backend connection error"
          message={error}
          onRetry={() => loadAllData(true)}
        />
      ) : null}

      {successMsg ? (
        <FeedbackBanner
          type="success"
          title="Saved"
          message={successMsg}
          onDismiss={() => setSuccessMsg('')}
        />
      ) : null}

      <ScrollView
        style={styles.mainScroll}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#5145C8" />}
        keyboardShouldPersistTaps="handled"
      >
        {loading && tab !== 'Settings' ? (
          <View style={styles.loading}>
            <ActivityIndicator size="large" color="#5145C8" />
            <Text style={styles.loadingText}>Loading financial dashboard...</Text>
          </View>
        ) : tab === 'Dashboard' ? (
          <>
            {authUser ? (
              <View style={styles.profileCard}>
                <Pressable onPress={() => setProfileMenuOpen((v) => !v)} style={styles.profileHeaderRow}>
                  <View style={styles.profileAvatar}>
                    <Text style={styles.profileAvatarText}>
                      {(authUser.name || 'U').slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.profileWelcome}>Welcome, {authUser.name}!</Text>
                    <Text style={styles.profileEmail} numberOfLines={1}>
                      {authUser.email}
                    </Text>
                    <View style={styles.profileBadges}>
                      <View style={styles.profileRoleChip}>
                        <Text style={styles.profileRoleText}>Role: {formattedRole}</Text>
                      </View>
                      <View
                        style={[
                          styles.profileStatusChip,
                          authUser.active === false && styles.profileStatusDisabled,
                        ]}
                      >
                        <Text
                          style={[
                            styles.profileStatusText,
                            authUser.active === false && styles.profileStatusDisabledText,
                          ]}
                        >
                          Status: {accountStatusLabel}
                        </Text>
                      </View>
                    </View>
                  </View>
                  <Ionicons name={profileMenuOpen ? 'chevron-up' : 'chevron-down'} size={20} color="#6E748B" />
                </Pressable>

                {profileMenuOpen ? (
                  <View style={styles.profileDropdown}>
                    <View style={styles.profileMetaRow}>
                      <Text style={styles.profileMetaLabel}>Full Name</Text>
                      <Text style={styles.profileMetaValue}>{authUser.name}</Text>
                    </View>
                    <View style={styles.profileMetaRow}>
                      <Text style={styles.profileMetaLabel}>Email Address</Text>
                      <Text style={styles.profileMetaValue}>{authUser.email}</Text>
                    </View>
                    <View style={styles.profileMetaRow}>
                      <Text style={styles.profileMetaLabel}>Role / Status</Text>
                      <Text style={styles.profileMetaValue}>
                        {formattedRole} · {accountStatusLabel}
                      </Text>
                    </View>
                    <Pressable onPress={handleLogout} style={styles.logoutBtn}>
                      <Ionicons name="log-out-outline" size={17} color="#FFFFFF" />
                      <Text style={styles.logoutBtnText}>Logout</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ) : null}

            <DashboardFiltersBar
              draft={draftFilters}
              applied={appliedFilters}
              filterOptions={activeDashboard.filterOptions}
              loading={dashboardLoading}
              onDraftChange={setDraftFilters}
              onApply={handleApplyDashboardFilters}
              onReset={handleResetDashboardFilters}
            />

            <View style={styles.sectionHead}>
              <View>
                <Text style={styles.eyebrow}>DYNAMIC FINANCIAL KPI SUMMARY</Text>
                <Text style={styles.sectionTitle}>Overview</Text>
              </View>
              {dashboardLoading ? (
                <ActivityIndicator size="small" color="#5145C8" />
              ) : (
                <Text style={styles.updatedText}>{activeDashboard.kpis.transactionCount} records</Text>
              )}
            </View>

            <View style={styles.statsGrid}>
              <StatCard
                label="Total Expenses"
                value={formatMoneyExact(activeDashboard.kpis.totalExpenses)}
                note="Filtered spending total"
                icon="wallet-outline"
                tone="purple"
              />
              <StatCard
                label="Transactions"
                value={String(activeDashboard.kpis.transactionCount)}
                note="Matching entries"
                icon="receipt-outline"
                tone="blue"
              />
              <StatCard
                label="Average Expense"
                value={formatMoneyExact(activeDashboard.kpis.averageAmount)}
                note="Per transaction"
                icon="analytics-outline"
                tone="mint"
              />
              <StatCard
                label="Projects"
                value={String(activeDashboard.kpis.projectCount)}
                note="Active sites / projects"
                icon="briefcase-outline"
                tone="teal"
              />
              <StatCard
                label="Users"
                value={String(activeDashboard.kpis.userCount)}
                note="Distinct payers / users"
                icon="people-outline"
                tone="orange"
              />
              <StatCard
                label="Highest Expense"
                value={formatMoneyExact(activeDashboard.kpis.highestExpense)}
                note="Peak single entry"
                icon="trending-up-outline"
                tone="rose"
              />
            </View>

            <ProjectBarChartPanel
              byProject={activeDashboard.byProject}
              selectedProject={appliedFilters.projectName}
              onSelectProject={handleChartSelectProject}
            />

            <UserAnalysisPanel
              dashboard={activeDashboard}
              activeScope={appliedFilters.userScope}
              selectedUsername={appliedFilters.username}
              onSelectUser={handleChartSelectUser}
            />

            <DateTrendPanel
              dateTrend={activeDashboard.dateTrend}
              selectedGranularity={trendGranularity}
              onChangeGranularity={handleTrendGranularityChange}
            />

            <PaymentDonutPanel
              byPaymentType={activeDashboard.byPaymentType}
              totalExpenses={activeDashboard.kpis.totalExpenses}
            />

            <CategoryBreakdownPanel byCategory={activeDashboard.byCategory} />

            <Panel
              title="Filtered Expense Transactions"
              subtitle={`${dashFilteredTransactions.length} matching record${dashFilteredTransactions.length === 1 ? '' : 's'} · ${currentDashSortLabel}`}
              action={dashFilteredTransactions.length ? 'Export CSV' : undefined}
              onActionPress={
                dashFilteredTransactions.length
                  ? () => handleExportList(dashFilteredTransactions, appliedFilters.projectName)
                  : undefined
              }
            >
              <View style={styles.searchRow}>
                <View style={styles.searchBox}>
                  <Ionicons name="search" color="#8A91A6" size={17} />
                  <TextInput
                    value={dashTxSearch}
                    onChangeText={setDashTxSearch}
                    placeholder="Search vendor, project, description..."
                    placeholderTextColor="#9AA1B2"
                    style={styles.searchInput}
                  />
                  {dashTxSearch ? (
                    <Pressable onPress={() => setDashTxSearch('')} hitSlop={8}>
                      <Ionicons name="close-circle" size={17} color="#9AA1B2" />
                    </Pressable>
                  ) : null}
                </View>
                <Pressable onPress={() => setDashSortPickerOpen(true)} style={styles.sortBtn}>
                  <Ionicons name="swap-vertical" size={16} color="#5145C8" />
                  <Text style={styles.sortBtnText}>
                    {dashTxSort === 'newest' ? 'Newest' : dashTxSort === 'oldest' ? 'Oldest' : dashTxSort === 'highest' ? 'High ₹' : 'Low ₹'}
                  </Text>
                </Pressable>
              </View>

              <View style={{ marginTop: 12 }}>
                {dashFilteredTransactions.slice(0, dashTxLimit).map((expense) => (
                  <ExpenseCard
                    key={String(expense.id)}
                    expense={expense}
                    canModify={checkCanModify(expense)}
                    onPress={() => setSelectedExpense(expense)}
                    onEdit={() => openEdit(expense)}
                    onDelete={() => confirmDeleteExpense(expense)}
                  />
                ))}

                {!dashFilteredTransactions.length ? (
                  <EmptyState
                    title="No matching transactions"
                    text="Try adjusting or resetting your dashboard filters."
                  />
                ) : null}

                {dashFilteredTransactions.length > dashTxLimit ? (
                  <Pressable
                    onPress={() => setDashTxLimit((n) => n + 25)}
                    style={styles.loadMoreBtn}
                  >
                    <Text style={styles.loadMoreText}>
                      Show more ({dashFilteredTransactions.length - dashTxLimit} remaining)
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </Panel>
          </>
        ) : tab === 'All Expenses' ? (
          <>
            <View style={styles.sectionHead}>
              <View>
                <Text style={styles.eyebrow}>TRANSACTION REGISTER</Text>
                <Text style={styles.sectionTitle}>All Expenses</Text>
              </View>
              <View style={styles.headActions}>
                {filteredItems.length > 0 ? (
                  <Pressable
                    style={styles.exportChipBtn}
                    onPress={() => handleExportList(filteredItems, projectFilter === 'All' ? 'filtered' : projectFilter)}
                  >
                    <Ionicons name="download-outline" color="#5145C8" size={16} />
                    <Text style={styles.exportChipText}>CSV</Text>
                  </Pressable>
                ) : null}
                <Pressable style={styles.smallAdd} onPress={() => openCreate()}>
                  <Ionicons name="add" color="#FFFFFF" size={17} />
                  <Text style={styles.smallAddText}>Add</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.searchRow}>
              <View style={styles.searchBox}>
                <Ionicons name="search" color="#8A91A6" size={18} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search project, vendor, payer, description..."
                  placeholderTextColor="#9AA1B2"
                  style={styles.searchInput}
                />
                {search ? (
                  <Pressable onPress={() => setSearch('')} hitSlop={8}>
                    <Ionicons name="close-circle" size={18} color="#9AA1B2" />
                  </Pressable>
                ) : null}
              </View>
              <Pressable onPress={() => setSortPickerOpen(true)} style={styles.sortBtn}>
                <Ionicons name="swap-vertical" size={17} color="#5145C8" />
                <Text style={styles.sortBtnText} numberOfLines={1}>
                  {sortOrder === 'newest' ? 'Newest' : sortOrder === 'oldest' ? 'Oldest' : sortOrder === 'highest' ? 'High ₹' : 'Low ₹'}
                </Text>
              </Pressable>
            </View>

            {authUser ? (
              <View style={styles.scopeRow}>
                <FilterChip label="All Team Expenses" active={!onlyMine} onPress={() => setOnlyMine(false)} />
                <FilterChip label="Created by Me" active={onlyMine} onPress={() => setOnlyMine(true)} />
              </View>
            ) : null}

            <Text style={styles.filterLabel}>PROJECT</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipList}>
              {['All', ...projects].map((name) => (
                <FilterChip
                  key={name}
                  label={name}
                  active={projectFilter === name}
                  onPress={() => setProjectFilter(name)}
                />
              ))}
            </ScrollView>

            <Text style={styles.filterLabel}>CATEGORY</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipList}>
              {['All', ...allCategories].map((name) => (
                <FilterChip
                  key={name}
                  label={name}
                  active={categoryFilter === name}
                  onPress={() => setCategoryFilter(name)}
                />
              ))}
            </ScrollView>

            <Text style={styles.filterLabel}>PAYMENT TYPE</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipList}>
              {['All', ...allPaymentTypes].map((name) => (
                <FilterChip
                  key={name}
                  label={name}
                  active={paymentFilter === name}
                  onPress={() => setPaymentFilter(name)}
                />
              ))}
            </ScrollView>

            <Text style={styles.filterLabel}>DATE RANGE</Text>
            <View style={styles.dateFilterRow}>
              <Pressable onPress={() => setDateFilterTarget('from')} style={styles.dateFilterBtn}>
                <Ionicons name="calendar-outline" size={16} color="#5145C8" />
                <Text style={styles.dateFilterText} numberOfLines={1}>
                  {fromDate ? `From: ${formatDisplayDate(fromDate)}` : 'From date'}
                </Text>
              </Pressable>
              <Pressable onPress={() => setDateFilterTarget('to')} style={styles.dateFilterBtn}>
                <Ionicons name="calendar-outline" size={16} color="#5145C8" />
                <Text style={styles.dateFilterText} numberOfLines={1}>
                  {toDate ? `To: ${formatDisplayDate(toDate)}` : 'To date'}
                </Text>
              </Pressable>
            </View>

            <View style={styles.listSummary}>
              <View>
                <Text style={styles.listSummaryText}>
                  {filteredItems.length} transaction{filteredItems.length === 1 ? '' : 's'} · {currentSortLabel}
                </Text>
                {hasActiveListFilters ? (
                  <Pressable onPress={resetListFilters}>
                    <Text style={styles.clearFiltersText}>Clear all filters</Text>
                  </Pressable>
                ) : null}
              </View>
              <Text style={styles.listSummaryAmount}>{formatMoneyExact(filteredTotal)}</Text>
            </View>

            {filteredItems.map((expense) => (
              <ExpenseCard
                key={String(expense.id)}
                expense={expense}
                canModify={checkCanModify(expense)}
                onPress={() => setSelectedExpense(expense)}
                onEdit={() => openEdit(expense)}
                onDelete={() => confirmDeleteExpense(expense)}
              />
            ))}

            {!filteredItems.length ? (
              <EmptyState
                title="No matching expenses"
                text="Try clearing or adjusting your search, category, payment type, or date range filters."
              />
            ) : null}
          </>
        ) : tab === 'Projects' ? (
          <>
            <View style={styles.sectionHead}>
              <View>
                <Text style={styles.eyebrow}>PROJECT COST TRACKING</Text>
                <Text style={styles.sectionTitle}>Projects</Text>
              </View>
              <Text style={styles.updatedText}>{unfilteredSummary.projectCount} active</Text>
            </View>

            {unfilteredSummary.byProject.map((project) => (
              <Pressable
                key={project.project}
                onPress={() => setSelectedProject(project.project)}
                style={styles.projectCard}
              >
                <View style={styles.projectTop}>
                  <View style={styles.projectIcon}>
                    <Ionicons name="briefcase-outline" size={21} color="#5145C8" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.projectName} numberOfLines={1}>
                      {project.project}
                    </Text>
                    <Text style={styles.projectMeta}>
                      {project.count} transaction{project.count === 1 ? '' : 's'} · {project.percentage.toFixed(1)}% of total
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.projectAmount}>{formatMoneyExact(project.total)}</Text>
                    <Text style={styles.projectView}>Summary ›</Text>
                  </View>
                </View>
                <View style={styles.projectBarTrack}>
                  <View style={[styles.projectBarFill, { width: `${Math.max(3, project.percentage)}%` }]} />
                </View>
              </Pressable>
            ))}

            {!unfilteredSummary.byProject.length ? (
              <EmptyState
                title="No projects yet"
                text="Projects appear automatically when you add your first expense."
              />
            ) : null}
          </>
        ) : (
          <SettingsView expenses={items} realtimeStatus={realtimeStatus} />
        )}
      </ScrollView>

      <View style={styles.bottomNav}>
        <NavButton
          label="Dashboard"
          icon="grid-outline"
          activeIcon="grid"
          active={tab === 'Dashboard'}
          onPress={() => setTab('Dashboard')}
        />
        <NavButton
          label="Expenses"
          icon="receipt-outline"
          activeIcon="receipt"
          active={tab === 'All Expenses'}
          onPress={() => setTab('All Expenses')}
        />
        <Pressable onPress={() => openCreate()} style={styles.navAdd} accessibilityLabel="Add Expense">
          <Ionicons name="add" size={27} color="#FFFFFF" />
        </Pressable>
        <NavButton
          label="Projects"
          icon="briefcase-outline"
          activeIcon="briefcase"
          active={tab === 'Projects'}
          onPress={() => setTab('Projects')}
        />
        <NavButton
          label="Settings"
          icon="settings-outline"
          activeIcon="settings"
          active={tab === 'Settings'}
          onPress={() => setTab('Settings')}
        />
      </View>

      <ExpenseFormModal
        visible={formOpen}
        editing={editing}
        defaultProject={defaultProjectForForm}
        defaultPaidBy={authUser?.name}
        existingProjects={projects}
        knownPayers={knownPayers}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
          setDefaultProjectForForm(undefined);
        }}
        onSaved={handleSaved}
      />

      <ExpenseDetailModal
        expense={selectedExpense}
        canModify={selectedExpense ? checkCanModify(selectedExpense) : false}
        onClose={() => setSelectedExpense(null)}
        onEdit={openEdit}
        onArchive={confirmArchiveExpense}
        onDelete={confirmDeleteExpense}
      />

      <ProjectDetailModal
        projectName={selectedProject}
        expenses={items}
        overallTotal={unfilteredSummary.total}
        canModifyExpense={checkCanModify}
        onClose={() => setSelectedProject(null)}
        onAddExpense={(proj) => openCreate(proj)}
        onSelectExpense={(exp) => {
          setSelectedProject(null);
          setSelectedExpense(exp);
        }}
        onEditExpense={(exp) => {
          setSelectedProject(null);
          openEdit(exp);
        }}
        onDeleteExpense={confirmDeleteExpense}
        onFilterInAllExpenses={(proj) => {
          setProjectFilter(proj);
          setTab('All Expenses');
        }}
      />

      <PickerModal
        visible={sortPickerOpen}
        title="Sort Transactions"
        options={SORT_OPTIONS.map((opt) => ({ label: opt.label, value: opt.value }))}
        value={sortOrder}
        onSelect={(val) => setSortOrder(val as SortOrder)}
        onClose={() => setSortPickerOpen(false)}
      />

      <PickerModal
        visible={dashSortPickerOpen}
        title="Sort Dashboard Transactions"
        options={SORT_OPTIONS.map((opt) => ({ label: opt.label, value: opt.value }))}
        value={dashTxSort}
        onSelect={(val) => handleDashTxSortChange(val as SortOrder)}
        onClose={() => setDashSortPickerOpen(false)}
      />

      <DatePickerModal
        visible={dateFilterTarget !== null}
        title={dateFilterTarget === 'from' ? 'Filter From Date' : 'Filter To Date'}
        value={dateFilterTarget === 'from' ? fromDate : toDate}
        allowClear
        onSelect={(selected) => {
          if (dateFilterTarget === 'from') {
            setFromDate(selected);
            if (selected && toDate && selected > toDate) {
              setToDate(selected);
            }
          } else if (dateFilterTarget === 'to') {
            setToDate(selected);
            if (selected && fromDate && selected < fromDate) {
              setFromDate(selected);
            }
          }
        }}
        onClose={() => setDateFilterTarget(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F5F6FB' },
  headerWrap: { backgroundColor: '#4E42C4' },
  header: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  logo: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: { color: '#FFFFFF', fontSize: 18, fontWeight: '900', letterSpacing: 1.5 },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  liveDotOn: { backgroundColor: '#34D399' },
  liveDotWait: { backgroundColor: '#FBBF24' },
  liveDotOff: { backgroundColor: '#F87171' },
  brandSub: { color: '#D8D5FF', fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  profileCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E5E8F4',
    shadowColor: '#252058',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  profileHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  profileAvatar: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: '#5145C8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarText: { color: '#FFFFFF', fontSize: 20, fontWeight: '900' },
  profileWelcome: { color: '#211F3D', fontSize: 16, fontWeight: '900' },
  profileEmail: { color: '#6E748B', fontSize: 12, marginTop: 2 },
  profileBadges: { flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' },
  profileRoleChip: { backgroundColor: '#EEF2FF', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  profileRoleText: { color: '#4338CA', fontSize: 10, fontWeight: '800' },
  profileStatusChip: { backgroundColor: '#ECFDF5', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  profileStatusText: { color: '#14805C', fontSize: 10, fontWeight: '800' },
  profileStatusDisabled: { backgroundColor: '#FFF1F0' },
  profileStatusDisabledText: { color: '#C81E1E' },
  profileDropdown: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F2F8',
    gap: 6,
  },
  profileMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  profileMetaLabel: { color: '#7A8096', fontSize: 12, fontWeight: '700' },
  profileMetaValue: { color: '#211F3D', fontSize: 12, fontWeight: '700' },
  logoutBtn: {
    marginTop: 8,
    minHeight: 40,
    borderRadius: 11,
    backgroundColor: '#DC2626',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  logoutBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  headerAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFD66B',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 4,
  },
  headerAddText: { color: '#252058', fontSize: 12, fontWeight: '900' },
  headerBottomRow: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 16 },
  headerTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '900' },
  headerCaption: { color: '#DCD9FF', fontSize: 12, marginTop: 4 },
  mainScroll: { flex: 1 },
  content: { padding: 16, paddingBottom: 28 },
  loading: { paddingVertical: 80, alignItems: 'center', gap: 12 },
  loadingText: { color: '#7D8398', fontSize: 13, fontWeight: '600' },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 12 },
  eyebrow: { color: '#7D75CB', fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  sectionTitle: { color: '#211F3D', fontSize: 23, fontWeight: '900', marginTop: 2 },
  updatedText: { color: '#7D8398', fontSize: 12, fontWeight: '700', paddingBottom: 4 },
  headActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  exportChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0EEFF',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  exportChipText: { color: '#5145C8', fontSize: 12, fontWeight: '800' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  loadMoreBtn: {
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#F0EEFF',
    marginTop: 6,
  },
  loadMoreText: { color: '#5145C8', fontSize: 13, fontWeight: '800' },
  bottomNav: {
    height: 66,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E9ECF5',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 4,
  },
  navAdd: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#5145C8',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -20,
    borderWidth: 4,
    borderColor: '#F5F6FB',
    shadowColor: '#5145C8',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  smallAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#5145C8',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  smallAddText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  searchBox: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCE0EC',
    paddingHorizontal: 12,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: { flex: 1, color: '#211F3D', fontSize: 13 },
  sortBtn: {
    height: 46,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCE0EC',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  sortBtnText: { color: '#5145C8', fontSize: 12, fontWeight: '800' },
  scopeRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  filterLabel: { color: '#7D8398', fontSize: 11, fontWeight: '800', letterSpacing: 1, marginTop: 14, marginBottom: 8 },
  chipList: { gap: 8, paddingRight: 8 },
  dateFilterRow: { flexDirection: 'row', gap: 10 },
  dateFilterBtn: {
    flex: 1,
    minHeight: 42,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCE0EC',
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dateFilterText: { color: '#393B54', fontSize: 12, fontWeight: '700', flex: 1 },
  listSummary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#E9ECF5',
  },
  listSummaryText: { color: '#6E748B', fontSize: 12, fontWeight: '700' },
  clearFiltersText: { color: '#5145C8', fontSize: 12, fontWeight: '800', marginTop: 3 },
  listSummaryAmount: { color: '#211F3D', fontSize: 16, fontWeight: '900' },
  projectCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 15,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E9ECF5',
  },
  projectTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  projectIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#F0EEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  projectName: { color: '#211F3D', fontSize: 15, fontWeight: '800' },
  projectMeta: { color: '#7D8398', fontSize: 12, marginTop: 3 },
  projectAmount: { color: '#211F3D', fontSize: 15, fontWeight: '900' },
  projectView: { color: '#5145C8', fontSize: 12, marginTop: 3, fontWeight: '800' },
  projectBarTrack: { height: 7, backgroundColor: '#F0EFF8', borderRadius: 6, marginTop: 12, overflow: 'hidden' },
  projectBarFill: { height: 7, backgroundColor: '#5145C8', borderRadius: 6 },
});
