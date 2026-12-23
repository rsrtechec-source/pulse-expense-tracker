export type SortOrder = 'newest' | 'oldest' | 'highest' | 'lowest';
export type TrendGranularity = 'auto' | 'daily' | 'weekly' | 'monthly';
export type UserFilterScope = 'paidBy' | 'consolidated' | 'createdBy';

export type UserRole = 'admin' | 'manager' | 'employee' | 'customer';

export type User = {
  id: string | number;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  createdAt?: string;
};

export type AuthSession = {
  token: string;
  user: User;
};

export type Expense = {
  id: string | number;
  project: string;
  amount: number;
  date: string;
  paymentType: string;
  category: string;
  description: string;
  paidBy: string;
  paidByConsolidated?: string;
  paidFor: string;
  vendor?: string;
  receipt?: string | null;
  createdById?: string | number | null;
  createdByName?: string | null;
  createdByEmail?: string | null;
  archivedAt?: string | null;
  sheetsSyncStatus?: 'synced' | 'pending' | 'failed' | 'not_configured';
  sheetsSyncError?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type ExpenseInput = Omit<
  Expense,
  'id' | 'createdById' | 'createdByName' | 'createdByEmail' | 'archivedAt' | 'createdAt' | 'updatedAt'
>;

export type DashboardFilterQuery = {
  projectName?: string;
  username?: string;
  paidByGroup?: string;
  createdBy?: string;
  category?: string;
  paymentType?: string;
  vendor?: string;
  startDate?: string;
  endDate?: string;
  q?: string;
  sort?: SortOrder;
  trendGranularity?: TrendGranularity;
};

export type ReceiptScanResult = {
  amount: number | null;
  date: string | null;
  vendor: string | null;
  paymentType: string | null;
  confidence: 'high' | 'medium' | 'low' | 'none';
  source?: string;
  message?: string | null;
};

export type ProjectSummary = {
  project: string;
  total: number;
  count: number;
  average: number;
  percentage: number;
};

export type UserSummary = {
  userId?: string | number | null;
  username: string;
  total: number;
  count: number;
  average: number;
  percentage: number;
};

export type PaymentSummary = {
  type: string;
  total: number;
  count: number;
  percentage: number;
};

export type CategorySummary = {
  category: string;
  total: number;
  count: number;
  average: number;
  percentage: number;
};

export type DateTrendPoint = {
  bucket: string;
  label: string;
  total: number;
  count: number;
};

export type DashboardData = {
  total: number;
  averageAmount: number;
  count: number;
  projectCount: number;
  userCount: number;
  highestExpense: number;
  thisMonth: number;
  kpis: {
    totalExpenses: number;
    transactionCount: number;
    averageAmount: number;
    projectCount: number;
    userCount: number;
    highestExpense: number;
    thisMonth: number;
  };
  filterOptions: {
    projects: string[];
    paidByUsers: string[];
    consolidatedUsers: string[];
    createdByUsers: Array<{ id: string | number; name: string }>;
    vendors: string[];
    categories: string[];
    paymentTypes: string[];
    months: string[];
  };
  byProject: ProjectSummary[];
  byUser: UserSummary[];
  byConsolidatedUser: UserSummary[];
  byCreatedBy: UserSummary[];
  byPaymentType: PaymentSummary[];
  byCategory: CategorySummary[];
  dateTrend: {
    granularity: 'daily' | 'weekly' | 'monthly';
    points: DateTrendPoint[];
  };
  recentTransactions: Expense[];
  recent: Expense[];
};

export type StorageMode = 'local' | 'server';

export type HealthResponse = {
  ok: boolean;
  database: string;
  storage?: string;
  auth?: string;
  realtime?: string;
  emailConfigured?: boolean;
  googleSheets?: {
    configured: boolean;
    pendingCount?: number;
    lastSuccessAt: string | null;
    lastError: string | null;
  };
  mode?: StorageMode;
  error?: string;
};
