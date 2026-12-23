import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { api } from '../api';
import type { AuthSession } from '../types';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

export function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (session: AuthSession) => void;
}) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  const incomingUrl = Linking.useURL();

  useEffect(() => {
    if (!incomingUrl) return;
    try {
      const parsed = Linking.parse(incomingUrl);
      const tokenParam = parsed?.queryParams?.token;
      if (typeof tokenParam === 'string' && tokenParam.trim()) {
        setResetToken(tokenParam.trim());
        setMode('reset');
        setError('');
        setInfoMessage('Reset token loaded from email link. Enter your new password below.');
      }
    } catch {
      // Ignore unrelated deep links
    }
  }, [incomingUrl]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError('');
    setInfoMessage('');
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setError('');
    setInfoMessage('');

    const cleanEmail = email.trim().toLowerCase();
    if (mode === 'register' && !name.trim()) {
      setError('Enter your full name.');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid registered email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const session =
        mode === 'login'
          ? await api.login(cleanEmail, password)
          : await api.register(name.trim(), cleanEmail, password);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    if (submitting) return;
    setError('');
    setInfoMessage('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid registered email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.forgotPassword(cleanEmail);
      setInfoMessage(res.message);
      setMode('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process password reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    if (submitting) return;
    setError('');
    setInfoMessage('');

    if (!resetToken.trim() || resetToken.trim().length < 16) {
      setError('Paste the single-use reset token from your email.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.resetPassword(resetToken.trim(), newPassword);
      setPassword('');
      setResetToken('');
      setNewPassword('');
      setConfirmPassword('');
      setMode('login');
      setInfoMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <LinearGradient colors={['#252058', '#4E42C4', '#7264E6']} style={styles.hero}>
            <View style={styles.logoBox}>
              <Ionicons name="wallet" size={26} color="#5145C8" />
            </View>
            <Text style={styles.brand}>EXPENSE TRACKER</Text>
            <Text style={styles.brandSub}>SHARED COMPANY WORKSPACE</Text>
            <Text style={styles.heroTitle}>
              {mode === 'forgot'
                ? 'Forgot Password'
                : mode === 'reset'
                  ? 'Reset Your Password'
                  : 'Team Account Sign In'}
            </Text>
            <Text style={styles.heroDesc}>
              {mode === 'forgot' || mode === 'reset'
                ? 'Verify your registered email with a secure, expiring reset token.'
                : 'Automatically connected to the shared company server and real-time ledger.'}
            </Text>
          </LinearGradient>

          <View style={styles.card}>
            {mode === 'login' || mode === 'register' ? (
              <View style={styles.tabs}>
                <Pressable
                  onPress={() => switchMode('login')}
                  style={[styles.tab, mode === 'login' && styles.tabActive]}
                >
                  <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>Sign In</Text>
                </Pressable>
                <Pressable
                  onPress={() => switchMode('register')}
                  style={[styles.tab, mode === 'register' && styles.tabActive]}
                >
                  <Text style={[styles.tabText, mode === 'register' && styles.tabTextActive]}>Create Account</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable onPress={() => switchMode('login')} style={styles.backLinkRow}>
                <Ionicons name="arrow-back" size={16} color="#5145C8" />
                <Text style={styles.backLinkText}>Back to Sign In</Text>
              </Pressable>
            )}

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color="#B91C1C" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            {infoMessage ? (
              <View style={styles.infoBox}>
                <Ionicons name="checkmark-circle" size={18} color="#14805C" />
                <Text style={styles.infoText}>{infoMessage}</Text>
              </View>
            ) : null}

            {mode === 'forgot' ? (
              <>
                <View style={styles.field}>
                  <Text style={styles.label}>Registered Email Address</Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="name@company.com"
                    placeholderTextColor="#9AA1B2"
                    style={styles.input}
                  />
                </View>

                <Pressable
                  onPress={handleForgotPassword}
                  disabled={submitting}
                  style={[styles.submitBtn, submitting && { opacity: 0.7 }]}
                >
                  {submitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="mail-outline" size={20} color="#FFFFFF" />
                      <Text style={styles.submitText}>SEND RESET LINK</Text>
                    </>
                  )}
                </Pressable>

                <Pressable onPress={() => switchMode('reset')} style={styles.forgotLinkBtn}>
                  <Text style={styles.forgotLinkText}>Already have a reset token? Enter it here</Text>
                </Pressable>
              </>
            ) : mode === 'reset' ? (
              <>
                <View style={styles.field}>
                  <Text style={styles.label}>Reset Token</Text>
                  <TextInput
                    value={resetToken}
                    onChangeText={setResetToken}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="Paste single-use token from email"
                    placeholderTextColor="#9AA1B2"
                    style={styles.input}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.label}>New Password</Text>
                  <TextInput
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry
                    placeholder="Minimum 6 characters"
                    placeholderTextColor="#9AA1B2"
                    style={styles.input}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.label}>Confirm New Password</Text>
                  <TextInput
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry
                    placeholder="Re-enter new password"
                    placeholderTextColor="#9AA1B2"
                    style={styles.input}
                  />
                </View>

                <Pressable
                  onPress={handleResetPassword}
                  disabled={submitting}
                  style={[styles.submitBtn, submitting && { opacity: 0.7 }]}
                >
                  {submitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="key-outline" size={20} color="#FFFFFF" />
                      <Text style={styles.submitText}>UPDATE PASSWORD</Text>
                    </>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                {mode === 'register' ? (
                  <View style={styles.field}>
                    <Text style={styles.label}>Full Name</Text>
                    <TextInput
                      value={name}
                      onChangeText={setName}
                      placeholder="e.g. Harish Kumar"
                      placeholderTextColor="#9AA1B2"
                      style={styles.input}
                    />
                  </View>
                ) : null}

                <View style={styles.field}>
                  <Text style={styles.label}>Email Address</Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="name@company.com"
                    placeholderTextColor="#9AA1B2"
                    style={styles.input}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.label}>Password</Text>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    placeholder="Minimum 6 characters"
                    placeholderTextColor="#9AA1B2"
                    style={styles.input}
                  />
                </View>

                {mode === 'register' ? (
                  <Text style={styles.roleHint}>
                    New accounts are automatically activated inside the shared company workspace.
                  </Text>
                ) : null}

                <Pressable
                  onPress={handleSubmit}
                  disabled={submitting}
                  style={[styles.submitBtn, submitting && { opacity: 0.7 }]}
                >
                  {submitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons
                        name={mode === 'login' ? 'log-in-outline' : 'person-add-outline'}
                        size={20}
                        color="#FFFFFF"
                      />
                      <Text style={styles.submitText}>{mode === 'login' ? 'LOGIN' : 'CREATE ACCOUNT'}</Text>
                    </>
                  )}
                </Pressable>

                {mode === 'login' ? (
                  <Pressable onPress={() => switchMode('forgot')} style={styles.forgotLinkBtn}>
                    <Text style={styles.forgotLinkText}>Forgot Password?</Text>
                  </Pressable>
                ) : null}
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F5F6FB' },
  scroll: { paddingBottom: 36 },
  hero: {
    paddingHorizontal: 22,
    paddingTop: 28,
    paddingBottom: 30,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    alignItems: 'center',
  },
  logoBox: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  brand: { color: '#FFFFFF', fontSize: 22, fontWeight: '900', letterSpacing: 2 },
  brandSub: { color: '#D8D5FF', fontSize: 10, fontWeight: '800', letterSpacing: 0.9, marginTop: 3 },
  heroTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '800', marginTop: 18 },
  heroDesc: { color: '#E0DEFF', fontSize: 12, textAlign: 'center', marginTop: 6, lineHeight: 17 },
  card: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: -14,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E9ECF5',
    shadowColor: '#252058',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  tabs: { flexDirection: 'row', backgroundColor: '#F2F3F9', borderRadius: 12, padding: 4, marginBottom: 16 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 10 },
  tabActive: { backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 4, elevation: 1 },
  tabText: { color: '#6E748B', fontSize: 13, fontWeight: '700' },
  tabTextActive: { color: '#5145C8', fontWeight: '800' },
  backLinkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 14 },
  backLinkText: { color: '#5145C8', fontSize: 13, fontWeight: '800' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF1F0',
    borderColor: '#F5CBC8',
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    marginBottom: 14,
  },
  errorText: { color: '#991B1B', fontSize: 12, fontWeight: '600', flex: 1 },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    marginBottom: 14,
  },
  infoText: { color: '#065F46', fontSize: 12, fontWeight: '600', flex: 1 },
  field: { marginBottom: 14 },
  label: { color: '#393B54', fontSize: 12, fontWeight: '800', marginBottom: 6 },
  input: {
    minHeight: 46,
    backgroundColor: '#F8F9FD',
    borderColor: '#DCE0EC',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    color: '#211F3D',
    fontSize: 14,
  },
  roleHint: { color: '#6E748B', fontSize: 11, lineHeight: 16, marginBottom: 12 },
  submitBtn: {
    minHeight: 48,
    backgroundColor: '#5145C8',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  submitText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', letterSpacing: 0.4 },
  forgotLinkBtn: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 4,
  },
  forgotLinkText: { color: '#5145C8', fontSize: 13, fontWeight: '700' },
});
