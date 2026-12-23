import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, getAuthUser, hydrateClientConfig } from '../api';
import type { RealtimeStatus } from '../realtime';
import { exportExpensesCsv } from '../utils/exportCsv';
import type { Expense, HealthResponse, User, UserRole } from '../types';
import { Panel } from './Common';

const ROLE_ORDER: UserRole[] = ['employee', 'manager', 'admin', 'customer'];

export function SettingsView({
  expenses,
  realtimeStatus,
}: {
  expenses: Expense[];
  realtimeStatus: RealtimeStatus;
}) {
  const [currentUser, setCurrentUser] = useState<User | null>(getAuthUser());
  const [checking, setChecking] = useState(false);
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [retryingSheets, setRetryingSheets] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState('');

  const [team, setTeam] = useState<User[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<string | number | null>(null);

  // Admin: Add new employee directly in shared workspace
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpEmail, setNewEmpEmail] = useState('');
  const [newEmpPassword, setNewEmpPassword] = useState('');
  const [newEmpRole, setNewEmpRole] = useState<UserRole>('employee');
  const [creatingUser, setCreatingUser] = useState(false);

  const loadTeamIfAdmin = useCallback(async (user: User | null) => {
    if (user?.role !== 'admin') {
      setTeam([]);
      return;
    }
    setLoadingTeam(true);
    try {
      const users = await api.listUsers();
      setTeam(users);
    } catch {
      // Non-blocking if unreachable
    } finally {
      setLoadingTeam(false);
    }
  }, []);

  const checkHealth = useCallback(async () => {
    setChecking(true);
    setHealthError('');
    try {
      const res = await api.health();
      setHealth(res);
    } catch (err) {
      setHealth(null);
      setHealthError(err instanceof Error ? err.message : 'Unable to reach shared server.');
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const cfg = await hydrateClientConfig();
      setCurrentUser(cfg.user);
      await checkHealth();
      await loadTeamIfAdmin(cfg.user);
    })();
  }, [checkHealth, loadTeamIfAdmin]);

  const handleCycleRole = async (member: User) => {
    const idx = ROLE_ORDER.indexOf(member.role);
    const nextRole = ROLE_ORDER[(idx + 1) % ROLE_ORDER.length];
    setUpdatingUserId(member.id);
    try {
      const updated = await api.updateUser(member.id, { role: nextRole });
      setTeam((prev) => prev.map((u) => (String(u.id) === String(updated.id) ? updated : u)));
      if (currentUser && String(currentUser.id) === String(updated.id)) {
        setCurrentUser(updated);
      }
    } catch (err) {
      Alert.alert('Role update failed', err instanceof Error ? err.message : 'Unable to update user role.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleToggleActive = async (member: User) => {
    setUpdatingUserId(member.id);
    try {
      const updated = await api.updateUser(member.id, { active: !member.active });
      setTeam((prev) => prev.map((u) => (String(u.id) === String(updated.id) ? updated : u)));
    } catch (err) {
      Alert.alert('Status update failed', err instanceof Error ? err.message : 'Unable to update account status.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleCreateEmployee = async () => {
    if (creatingUser) return;
    const cleanEmail = newEmpEmail.trim().toLowerCase();
    if (!newEmpName.trim() || !cleanEmail || newEmpPassword.length < 6) {
      Alert.alert('Missing details', 'Enter name, valid email, and password (minimum 6 characters).');
      return;
    }
    setCreatingUser(true);
    try {
      const created = await api.createUser({
        name: newEmpName.trim(),
        email: cleanEmail,
        password: newEmpPassword,
        role: newEmpRole,
      });
      setTeam((prev) => [...prev, created]);
      setNewEmpName('');
      setNewEmpEmail('');
      setNewEmpPassword('');
      setNewEmpRole('employee');
      setAddFormOpen(false);
      Alert.alert('Account Activated', `${created.name} (${created.role}) can now sign in to the shared workspace.`);
    } catch (err) {
      Alert.alert('Create User Failed', err instanceof Error ? err.message : 'Unable to create employee account.');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleSyncSheets = async () => {
    setSyncingSheets(true);
    try {
      const res = await api.syncGoogleSheets();
      await checkHealth();
      Alert.alert('Google Sheets Synced', `Successfully synced ${res.count} expense record(s) to Google Sheets.`);
    } catch (err) {
      Alert.alert('Google Sheets Sync Failed', err instanceof Error ? err.message : 'Unable to sync to Google Sheets.');
    } finally {
      setSyncingSheets(false);
    }
  };

  const handleRetryPendingSheets = async () => {
    setRetryingSheets(true);
    try {
      const res = await api.retryGoogleSheets();
      await checkHealth();
      Alert.alert(
        'Sync Retry Complete',
        `Processed ${res.processed} queued item(s). Succeeded: ${res.succeeded}, Remaining: ${res.remaining}.`,
      );
    } catch (err) {
      Alert.alert('Retry Failed', err instanceof Error ? err.message : 'Unable to retry Google Sheets sync.');
    } finally {
      setRetryingSheets(false);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      await exportExpensesCsv(expenses, 'all');
    } catch (err) {
      Alert.alert('Export failed', err instanceof Error ? err.message : 'Unable to export CSV.');
    } finally {
      setExportingCsv(false);
    }
  };

  const pendingCount = Number(health?.googleSheets?.pendingCount || 0);

  return (
    <>
      <View style={styles.sectionHead}>
        <View>
          <Text style={styles.eyebrow}>WORKSPACE, TEAM & SYNC</Text>
          <Text style={styles.sectionTitle}>Settings</Text>
        </View>
      </View>

      <Panel
        title="Shared Server & Google Sheets Status"
        subtitle="Central PostgreSQL + Socket.IO Real-Time + Google Sheets Sync"
      >
        <View style={styles.statusRow}>
          <View style={[styles.statusBadge, health?.ok ? styles.statusOk : styles.statusDown]}>
            <Ionicons
              name={health?.ok ? 'checkmark-circle' : 'alert-circle'}
              size={18}
              color={health?.ok ? '#14805C' : '#C81E1E'}
            />
            <Text style={[styles.statusText, health?.ok ? styles.statusTextOk : styles.statusTextDown]}>
              {checking ? 'Checking...' : health?.ok ? 'Connected' : 'Disconnected'}
            </Text>
          </View>
          <Pressable onPress={checkHealth} disabled={checking} style={styles.testBtn}>
            {checking ? (
              <ActivityIndicator size="small" color="#5145C8" />
            ) : (
              <>
                <Ionicons name="refresh" size={16} color="#5145C8" />
                <Text style={styles.testBtnText}>Retry Connection</Text>
              </>
            )}
          </Pressable>
        </View>

        <View style={styles.kvGrid}>
          <InfoLine label="Database" value={health?.database || (healthError ? 'unreachable' : 'checking')} />
          <InfoLine
            label="Real-Time Updates"
            value={
              realtimeStatus === 'connected'
                ? 'Socket.IO Live'
                : realtimeStatus === 'connecting'
                  ? 'Reconnecting...'
                  : 'Disconnected'
            }
          />
          <InfoLine label="Receipt Storage" value={health?.storage || 'postgres-receipts'} />
          <InfoLine
            label="Google Sheets Sync"
            value={
              !health?.googleSheets?.configured
                ? 'Not configured on server'
                : pendingCount > 0
                  ? `Pending retry (${pendingCount} queued)`
                  : 'Synced & active'
            }
          />
          {health?.googleSheets?.lastError ? (
            <InfoLine label="Last Sync Note" value={health.googleSheets.lastError} />
          ) : null}
          <InfoLine
            label="Reset Email Delivery"
            value={health?.emailConfigured ? 'Configured (SMTP)' : 'Not configured on server'}
          />
        </View>

        {healthError ? <Text style={styles.errorText}>{healthError}</Text> : null}

        <View style={styles.exportRow}>
          <Pressable onPress={handleExportCsv} disabled={exportingCsv} style={styles.csvBtn}>
            <Ionicons name="download-outline" size={17} color="#5145C8" />
            <Text style={styles.csvBtnText}>{exportingCsv ? 'Preparing...' : 'Download CSV'}</Text>
          </Pressable>
          {currentUser?.role === 'admin' ? (
            <Pressable onPress={handleSyncSheets} disabled={syncingSheets} style={styles.sheetsBtn}>
              {syncingSheets ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="sync-outline" size={17} color="#FFFFFF" />
                  <Text style={styles.sheetsBtnText}>Sync Google Sheets</Text>
                </>
              )}
            </Pressable>
          ) : null}
        </View>

        {pendingCount > 0 ? (
          <Pressable onPress={handleRetryPendingSheets} disabled={retryingSheets} style={styles.retryQueueBtn}>
            <Ionicons name="refresh-circle-outline" size={17} color="#92400E" />
            <Text style={styles.retryQueueText}>
              {retryingSheets ? 'Retrying pending syncs...' : `Retry ${pendingCount} Pending Google Sheet Sync(s)`}
            </Text>
          </Pressable>
        ) : null}
      </Panel>

      {currentUser?.role === 'admin' ? (
        <Panel
          title="Team Management (Admin)"
          subtitle="Create and manage shared workspace accounts"
          action={addFormOpen ? 'Cancel' : '+ Add Employee'}
          onActionPress={() => setAddFormOpen((v) => !v)}
        >
          {addFormOpen ? (
            <View style={styles.addEmpBox}>
              <TextInput
                value={newEmpName}
                onChangeText={setNewEmpName}
                placeholder="Full Name"
                placeholderTextColor="#9AA1B2"
                style={styles.input}
              />
              <TextInput
                value={newEmpEmail}
                onChangeText={setNewEmpEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="Email Address"
                placeholderTextColor="#9AA1B2"
                style={styles.input}
              />
              <TextInput
                value={newEmpPassword}
                onChangeText={setNewEmpPassword}
                secureTextEntry
                placeholder="Initial Password (min 6 chars)"
                placeholderTextColor="#9AA1B2"
                style={styles.input}
              />
              <View style={styles.roleChips}>
                {ROLE_ORDER.map((r) => (
                  <Pressable
                    key={r}
                    onPress={() => setNewEmpRole(r)}
                    style={[styles.roleToggle, newEmpRole === r && styles.roleToggleAdmin]}
                  >
                    <Text style={[styles.roleToggleText, newEmpRole === r && styles.roleToggleTextAdmin]}>{r}</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable onPress={handleCreateEmployee} disabled={creatingUser} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>
                  {creatingUser ? 'Activating Account...' : 'Create & Activate Employee'}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {loadingTeam ? (
            <ActivityIndicator color="#5145C8" style={{ paddingVertical: 14 }} />
          ) : team.length ? (
            team.map((member) => {
              const busy = updatingUserId !== null && String(updatingUserId) === String(member.id);
              const isSelf = String(member.id) === String(currentUser.id);
              return (
                <View key={String(member.id)} style={styles.memberRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.memberName}>
                      {member.name} {isSelf ? '(You)' : ''}
                    </Text>
                    <Text style={styles.memberEmail}>{member.email}</Text>
                  </View>
                  <Pressable
                    onPress={() => handleCycleRole(member)}
                    disabled={busy}
                    style={[styles.roleToggle, member.role === 'admin' && styles.roleToggleAdmin]}
                  >
                    <Text style={[styles.roleToggleText, member.role === 'admin' && styles.roleToggleTextAdmin]}>
                      {member.role}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleToggleActive(member)}
                    disabled={busy || isSelf}
                    style={[styles.activeToggle, !member.active && styles.inactiveToggle, isSelf && { opacity: 0.45 }]}
                  >
                    <Text style={[styles.activeToggleText, !member.active && styles.inactiveToggleText]}>
                      {member.active ? 'Active' : 'Disabled'}
                    </Text>
                  </Pressable>
                </View>
              );
            })
          ) : (
            <Text style={styles.inputHint}>No team members loaded yet.</Text>
          )}
        </Panel>
      ) : null}

      <Panel title="Application Info" subtitle="Expense Tracker — Multi-User Workspace">
        <InfoLine label="Application" value="Expense Tracker" />
        <InfoLine label="Version" value="1.0.0" />
        <InfoLine label="Architecture" value="Shared PostgreSQL + Socket.IO + Google Sheets Sync" />
      </Panel>
    </>
  );
}

function InfoLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoLine}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHead: { marginBottom: 4 },
  eyebrow: { color: '#7D75CB', fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  sectionTitle: { color: '#211F3D', fontSize: 24, fontWeight: '900', marginTop: 2 },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12 },
  statusOk: { backgroundColor: '#ECFDF5' },
  statusDown: { backgroundColor: '#FFF1F0' },
  statusText: { fontSize: 13, fontWeight: '800' },
  statusTextOk: { color: '#14805C' },
  statusTextDown: { color: '#C81E1E' },
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0EEFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  testBtnText: { color: '#5145C8', fontSize: 12, fontWeight: '800' },
  kvGrid: { gap: 8 },
  infoLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#F2F3F8',
    gap: 12,
  },
  infoLabel: { color: '#7A8096', fontSize: 12, fontWeight: '700' },
  infoValue: { color: '#211F3D', fontSize: 12, fontWeight: '700', flex: 1, textAlign: 'right' },
  errorText: { color: '#B91C1C', fontSize: 12, marginTop: 10, lineHeight: 17 },
  exportRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  csvBtn: {
    flex: 1,
    minHeight: 42,
    backgroundColor: '#F0EEFF',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  csvBtnText: { color: '#5145C8', fontSize: 12, fontWeight: '800' },
  sheetsBtn: {
    flex: 1,
    minHeight: 42,
    backgroundColor: '#14805C',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  sheetsBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  retryQueueBtn: {
    marginTop: 10,
    minHeight: 40,
    backgroundColor: '#FEF3C7',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  retryQueueText: { color: '#92400E', fontSize: 12, fontWeight: '800' },
  addEmpBox: { gap: 10, marginBottom: 14, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: '#F2F3F8' },
  roleChips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F2F3F8',
  },
  memberName: { color: '#211F3D', fontSize: 13, fontWeight: '800' },
  memberEmail: { color: '#7A8096', fontSize: 11, marginTop: 2 },
  roleToggle: { backgroundColor: '#F3F4F9', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  roleToggleAdmin: { backgroundColor: '#FEF3C7' },
  roleToggleText: { color: '#454962', fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
  roleToggleTextAdmin: { color: '#92400E' },
  activeToggle: { backgroundColor: '#ECFDF5', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  inactiveToggle: { backgroundColor: '#FFF1F0' },
  activeToggleText: { color: '#14805C', fontSize: 11, fontWeight: '800' },
  inactiveToggleText: { color: '#C81E1E' },
  inputHint: { color: '#6E748B', fontSize: 12, marginBottom: 10, lineHeight: 17 },
  input: {
    minHeight: 44,
    backgroundColor: '#F8F9FD',
    borderColor: '#DCE0EC',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    color: '#211F3D',
    fontSize: 13,
  },
  primaryBtn: {
    minHeight: 44,
    backgroundColor: '#5145C8',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});
