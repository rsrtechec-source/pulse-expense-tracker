import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform, type ImageSourcePropType } from 'react-native';
import type * as ImagePicker from 'expo-image-picker';
import { ALLOWED_RECEIPT_MIME_TYPES, MAX_RECEIPT_BYTES } from './constants';
import type {
  AuthSession,
  DashboardData,
  DashboardFilterQuery,
  Expense,
  ExpenseInput,
  HealthResponse,
  ReceiptScanResult,
  StorageMode,
  User,
  UserRole,
} from './types';

const AUTH_TOKEN_KEY = 'pulse_auth_token';
const AUTH_USER_KEY = 'pulse_auth_user';
const DEFAULT_API_URL = (
  process.env.EXPO_PUBLIC_API_URL || 'https://pulse-expense-api.onrender.com/api'
).replace(/\/+$/, '');

const activeApiUrl = DEFAULT_API_URL;
const activeStorageMode: StorageMode = 'server';
let activeToken: string | null = null;
let activeUser: User | null = null;
let hydrated = false;
let unauthorizedListener: (() => void) | null = null;

async function readSecret(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return AsyncStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

async function writeSecret(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function deleteSecret(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export function setOnUnauthorized(listener: (() => void) | null): void {
  unauthorizedListener = listener;
}

export function getDefaultApiUrl(): string {
  return DEFAULT_API_URL;
}

export function getActiveApiUrl(): string {
  return activeApiUrl;
}

export function getActiveStorageMode(): StorageMode {
  return activeStorageMode;
}

export function getAuthToken(): string | null {
  return activeToken;
}

export function getAuthUser(): User | null {
  return activeUser;
}

export function canModifyExpense(expense: Expense, user: User | null, mode: StorageMode = 'server'): boolean {
  if (mode === 'local') return true;
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'manager') return true;
  return (
    expense.createdById !== null &&
    expense.createdById !== undefined &&
    String(expense.createdById) === String(user.id)
  );
}

export async function hydrateClientConfig(): Promise<{
  apiUrl: string;
  storageMode: StorageMode;
  user: User | null;
  token: string | null;
}> {
  if (hydrated) {
    return {
      apiUrl: activeApiUrl,
      storageMode: activeStorageMode,
      user: activeUser,
      token: activeToken,
    };
  }
  try {
    const [savedToken, savedUser] = await Promise.all([
      readSecret(AUTH_TOKEN_KEY),
      AsyncStorage.getItem(AUTH_USER_KEY),
    ]);
    if (savedToken) {
      activeToken = savedToken;
    }
    if (savedUser) {
      activeUser = JSON.parse(savedUser) as User;
    }
  } catch {
    // Keep safe defaults if secure storage is temporarily unavailable
  }
  hydrated = true;
  return {
    apiUrl: activeApiUrl,
    storageMode: activeStorageMode,
    user: activeUser,
    token: activeToken,
  };
}

export const hydrateApiUrl = async (): Promise<string> => {
  const cfg = await hydrateClientConfig();
  return cfg.apiUrl;
};

export async function saveAuthSession(session: AuthSession): Promise<AuthSession> {
  activeToken = session.token;
  activeUser = session.user;
  await Promise.all([
    writeSecret(AUTH_TOKEN_KEY, session.token),
    AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(session.user)),
  ]);
  hydrated = true;
  return session;
}

export async function clearAuthSession(): Promise<void> {
  activeToken = null;
  activeUser = null;
  await Promise.all([deleteSecret(AUTH_TOKEN_KEY), AsyncStorage.removeItem(AUTH_USER_KEY)]);
}

export function getApiServerOrigin(): string {
  return activeApiUrl.replace(/\/api$/i, '');
}

export function resolveReceiptUrl(receipt?: string | null): string | null {
  if (!receipt) return null;
  const trimmed = receipt.trim();
  if (!trimmed) return null;

  if (/^(file|content|data|blob):/i.test(trimmed)) {
    return trimmed;
  }

  const origin = getApiServerOrigin();
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/api/receipts/')) {
    return `${origin}${trimmed}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.pathname.startsWith('/uploads/') || parsed.pathname.startsWith('/api/receipts/')) &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return `${origin}${parsed.pathname}`;
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

export function getReceiptImageSource(uri: string): ImageSourcePropType {
  if (activeToken && /^https?:\/\//i.test(uri) && uri.includes('/api/receipts/')) {
    return {
      uri,
      headers: { Authorization: `Bearer ${activeToken}` },
    };
  }
  return { uri };
}

export function getExternalReceiptUrl(uri: string): string {
  if (activeToken && /^https?:\/\//i.test(uri) && uri.includes('/api/receipts/')) {
    const sep = uri.includes('?') ? '&' : '?';
    return `${uri}${sep}token=${encodeURIComponent(activeToken)}`;
  }
  return uri;
}

export function validateReceiptAsset(asset: ImagePicker.ImagePickerAsset): string | null {
  const mime = (asset.mimeType || '').toLowerCase();
  const fileName = (asset.fileName || asset.uri || '').toLowerCase();
  const hasAllowedExtension = /\.(jpe?g|png|webp)(\?.*)?$/i.test(fileName);

  if (mime && !ALLOWED_RECEIPT_MIME_TYPES.includes(mime)) {
    return 'Unsupported receipt format. Please select a JPG, PNG, or WEBP image.';
  }
  if (!mime && !hasAllowedExtension) {
    return 'Unsupported file type. Please choose a JPG, PNG, or WEBP receipt image.';
  }
  if (typeof asset.fileSize === 'number' && asset.fileSize > MAX_RECEIPT_BYTES) {
    return 'Receipt image exceeds the 8 MB limit. Please choose a smaller image.';
  }
  return null;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 45000,
  requiresAuth = true,
): Promise<T> {
  await hydrateClientConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${activeApiUrl}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(requiresAuth && activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        ...options.headers,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Request timed out connecting to the server. Check your internet connection and tap Retry.');
    }
    throw new Error('Unable to connect to the shared company server. Check your network connection and tap Retry.');
  } finally {
    clearTimeout(timer);
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && requiresAuth) {
      await clearAuthSession();
      unauthorizedListener?.();
    }
    throw new Error(payload.error || `Request failed with status ${response.status}`);
  }
  return payload as T;
}

async function buildReceiptFormData(uri: string, fileName?: string, mimeType?: string): Promise<FormData> {
  const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType || 'image/jpeg';
  const resolvedName = fileName || `receipt-${Date.now()}.jpg`;
  const form = new FormData();
  if (Platform.OS === 'web') {
    const fileResponse = await fetch(uri);
    const blob = await fileResponse.blob();
    form.append('receipt', blob, resolvedName);
  } else {
    form.append('receipt', {
      uri,
      name: resolvedName,
      type: normalizedMime,
    } as unknown as Blob);
  }
  return form;
}

export const api = {
  health: async (): Promise<HealthResponse> => {
    const remote = await request<HealthResponse>('/health', {}, 35000, false);
    return { ...remote, mode: 'server' };
  },
  login: async (email: string, password: string): Promise<AuthSession> => {
    const session = await request<AuthSession>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
      45000,
      false,
    );
    return saveAuthSession(session);
  },
  register: async (name: string, email: string, password: string): Promise<AuthSession> => {
    const session = await request<AuthSession>(
      '/auth/register',
      { method: 'POST', body: JSON.stringify({ name, email, password }) },
      45000,
      false,
    );
    return saveAuthSession(session);
  },
  forgotPassword: (email: string) =>
    request<{ sent: boolean; message: string }>(
      '/auth/forgot-password',
      { method: 'POST', body: JSON.stringify({ email }) },
      35000,
      false,
    ),
  resetPassword: (token: string, newPassword: string) =>
    request<{ reset: boolean; message: string }>(
      '/auth/reset-password',
      { method: 'POST', body: JSON.stringify({ token, newPassword }) },
      35000,
      false,
    ),
  me: async (): Promise<User> => {
    const res = await request<{ user: User }>('/auth/me');
    if (activeToken) {
      await saveAuthSession({ token: activeToken, user: res.user });
    }
    return res.user;
  },
  listUsers: () => request<User[]>('/users'),
  createUser: (payload: { name: string; email: string; password: string; role?: UserRole }) =>
    request<User>('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (id: string | number, patch: { role?: UserRole; active?: boolean }) =>
    request<User>(`/users/${encodeURIComponent(String(id))}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  syncGoogleSheets: () =>
    request<{ synced: boolean; count: number }>('/sheets/sync', { method: 'POST' }, 25000),
  retryGoogleSheets: () =>
    request<{ processed: number; succeeded: number; remaining: number; googleSheets?: HealthResponse['googleSheets'] }>(
      '/sheets/retry',
      { method: 'POST' },
      25000,
    ),
  listExpenses: async (): Promise<Expense[]> => request<Expense[]>('/expenses'),
  createExpense: async (expense: ExpenseInput): Promise<Expense> =>
    request<Expense>('/expenses', { method: 'POST', body: JSON.stringify(expense) }),
  updateExpense: async (id: string | number, expense: ExpenseInput): Promise<Expense> =>
    request<Expense>(`/expenses/${encodeURIComponent(String(id))}`, {
      method: 'PUT',
      body: JSON.stringify(expense),
    }),
  archiveExpense: async (id: string | number): Promise<{ archived: boolean }> =>
    request<{ archived: boolean }>(`/expenses/${encodeURIComponent(String(id))}/archive`, {
      method: 'POST',
    }),
  deleteExpense: async (id: string | number): Promise<{ deleted: boolean }> =>
    request<{ deleted: boolean }>(`/expenses/${encodeURIComponent(String(id))}`, { method: 'DELETE' }),
  dashboard: async (filters: DashboardFilterQuery = {}): Promise<DashboardData> => {
    const params = new URLSearchParams();
    if (filters.projectName && filters.projectName !== 'All Projects') params.set('projectName', filters.projectName);
    if (filters.username && filters.username !== 'All Users') params.set('username', filters.username);
    if (filters.paidByGroup && filters.paidByGroup !== 'All Users') params.set('paidByGroup', filters.paidByGroup);
    if (filters.createdBy && filters.createdBy !== 'All Users') params.set('createdBy', filters.createdBy);
    if (filters.category && filters.category !== 'All Categories') params.set('category', filters.category);
    if (filters.paymentType && filters.paymentType !== 'All Payment Modes') {
      params.set('paymentType', filters.paymentType);
    }
    if (filters.vendor && filters.vendor !== 'All Vendors') params.set('vendor', filters.vendor);
    if (filters.startDate) params.set('startDate', filters.startDate);
    if (filters.endDate) params.set('endDate', filters.endDate);
    if (filters.q) params.set('q', filters.q);
    if (filters.sort) params.set('sort', filters.sort);
    if (filters.trendGranularity) params.set('trendGranularity', filters.trendGranularity);
    const qs = params.toString();
    return request<DashboardData>(`/expenses/dashboard${qs ? `?${qs}` : ''}`);
  },
  uploadReceipt: async (uri: string, fileName?: string, mimeType?: string): Promise<{ url: string; path?: string }> => {
    const form = await buildReceiptFormData(uri, fileName, mimeType);
    return request<{ url: string; path?: string }>('/upload', { method: 'POST', body: form }, 30000);
  },
  scanReceipt: async (uri: string, fileName?: string, mimeType?: string): Promise<ReceiptScanResult> => {
    const form = await buildReceiptFormData(uri, fileName, mimeType);
    return request<ReceiptScanResult>('/receipts/scan', { method: 'POST', body: form }, 45000);
  },
};
