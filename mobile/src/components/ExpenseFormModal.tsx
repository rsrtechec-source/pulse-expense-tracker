import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { api, getReceiptImageSource, resolveReceiptUrl, validateReceiptAsset } from '../api';
import {
  CATEGORIES,
  PAYMENT_TYPES,
  formatDisplayDate,
  getLocalDateString,
  isValidDateString,
} from '../constants';
import type { Expense, ExpenseInput } from '../types';
import { FormField, SelectButton } from './Common';
import { PickerModal } from './PickerModal';
import { DatePickerModal } from './DatePickerModal';

type FormState = {
  project: string;
  amount: string;
  date: string;
  paymentType: string;
  category: string;
  paidBy: string;
  paidByConsolidated: string;
  paidFor: string;
  vendor: string;
  description: string;
  receipt: string;
};

type FormErrors = Partial<Record<'project' | 'amount' | 'date' | 'paidBy' | 'paidFor' | 'receipt', string>>;

function sanitizeDecimalInput(value: string): string {
  const cleaned = value.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}`;
}

export function ExpenseFormModal({
  visible,
  editing,
  defaultProject,
  defaultPaidBy,
  existingProjects,
  knownPayers,
  onClose,
  onSaved,
}: {
  visible: boolean;
  editing: Expense | null;
  defaultProject?: string;
  defaultPaidBy?: string;
  existingProjects: string[];
  knownPayers: string[];
  onClose: () => void;
  onSaved: (mode: 'created' | 'updated', expense: Expense) => void;
}) {
  const [form, setForm] = useState<FormState>({
    project: '',
    amount: '',
    date: getLocalDateString(),
    paymentType: 'UPI',
    category: 'Other',
    paidBy: '',
    paidByConsolidated: '',
    paidFor: '',
    vendor: '',
    description: '',
    receipt: '',
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [receiptLocal, setReceiptLocal] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [detectedScanAmount, setDetectedScanAmount] = useState<number | null>(null);
  const [ocrAmountConfirmed, setOcrAmountConfirmed] = useState(false);
  const [scanNote, setScanNote] = useState<{ tone: 'success' | 'warn' | 'info'; text: string } | null>(null);
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [picker, setPicker] = useState<{
    title: string;
    options: string[];
    value: string;
    onSelect: (val: string) => void;
  } | null>(null);
  const submitLockRef = useRef(false);

  useEffect(() => {
    if (!visible) return;
    if (editing) {
      setForm({
        project: editing.project || '',
        amount: String(editing.amount ?? ''),
        date: editing.date || getLocalDateString(),
        paymentType: editing.paymentType || 'UPI',
        category: editing.category || 'Other',
        paidBy: editing.paidBy || '',
        paidByConsolidated: editing.paidByConsolidated || '',
        paidFor: editing.paidFor || '',
        vendor: editing.vendor || '',
        description: editing.description || '',
        receipt: editing.receipt || '',
      });
    } else {
      setForm({
        project: defaultProject || '',
        amount: '',
        date: getLocalDateString(),
        paymentType: 'UPI',
        category: 'Other',
        paidBy: defaultPaidBy || '',
        paidByConsolidated: '',
        paidFor: '',
        vendor: '',
        description: '',
        receipt: '',
      });
    }
    setReceiptLocal(null);
    setErrors({});
    setSaving(false);
    setUploadingReceipt(false);
    setScanningReceipt(false);
    setDetectedScanAmount(null);
    setOcrAmountConfirmed(false);
    setScanNote(null);
    submitLockRef.current = false;
  }, [visible, editing, defaultProject, defaultPaidBy]);

  const setField = (key: keyof FormState, value: string) => {
    setForm((cur) => ({ ...cur, [key]: value }));
    if (key === 'amount' && detectedScanAmount !== null) {
      setOcrAmountConfirmed(true);
      setScanNote({
        tone: 'success',
        text: `Amount manually verified/corrected (detected ₹${detectedScanAmount.toLocaleString('en-IN')}).`,
      });
    }
    if (key in errors) {
      setErrors((cur) => ({ ...cur, [key]: undefined }));
    }
  };

  const scanReceiptAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    setScanningReceipt(true);
    setScanNote(null);
    setDetectedScanAmount(null);
    setOcrAmountConfirmed(false);
    try {
      const result = await api.scanReceipt(
        asset.uri,
        asset.fileName || `receipt-${Date.now()}.jpg`,
        asset.mimeType || 'image/jpeg',
      );
      if (result.amount && result.amount > 0) {
        const nextAmount = String(result.amount);
        setDetectedScanAmount(result.amount);
        setOcrAmountConfirmed(false);
        setForm((cur) => ({
          ...cur,
          amount: nextAmount,
          date: !cur.date && result.date ? result.date : result.date && !editing ? result.date : cur.date,
          vendor: !cur.vendor.trim() && result.vendor ? result.vendor : cur.vendor,
          paymentType:
            result.paymentType && PAYMENT_TYPES.includes(result.paymentType) ? result.paymentType : cur.paymentType,
        }));
        setErrors((cur) => ({ ...cur, amount: undefined }));
        const extras: string[] = [`₹${result.amount.toLocaleString('en-IN')}`];
        if (result.vendor) extras.push(result.vendor);
        if (result.date) extras.push(result.date);
        setScanNote({
          tone: 'warn',
          text: `OCR detected ${extras.join(' · ')} (${result.confidence} match). Tap Confirm Amount or edit manually before saving.`,
        });
      } else {
        setScanNote({
          tone: 'info',
          text:
            result.message ||
            'Could not auto-detect an amount from this receipt image. Please enter the amount manually.',
        });
      }
    } catch {
      setScanNote({
        tone: 'info',
        text: 'Receipt auto-scan unavailable right now. Please enter the amount manually.',
      });
    } finally {
      setScanningReceipt(false);
    }
  };

  const chooseReceipt = async (source: 'camera' | 'gallery') => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Camera permission required', 'Please allow camera access in settings to capture a receipt.');
          return;
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Gallery permission required', 'Please allow photo library access to select a receipt.');
          return;
        }
      }

      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.75 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.75 });

      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const validationError = validateReceiptAsset(asset);
      if (validationError) {
        setErrors((cur) => ({ ...cur, receipt: validationError }));
        Alert.alert('Invalid receipt file', validationError);
        return;
      }

      setReceiptLocal(asset);
      setErrors((cur) => ({ ...cur, receipt: undefined }));
      void scanReceiptAsset(asset);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to select receipt image.';
      Alert.alert('Receipt selection failed', msg);
    }
  };

  const validate = (): boolean => {
    const nextErrors: FormErrors = {};
    const parsedAmount = Number(form.amount);

    if (!form.project.trim()) nextErrors.project = 'Project name is required.';
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      nextErrors.amount = 'Enter a valid amount greater than ₹0.';
    } else if (detectedScanAmount !== null && !ocrAmountConfirmed) {
      nextErrors.amount = 'Please review and confirm (or manually edit) the OCR-detected receipt amount before saving.';
    }
    if (!isValidDateString(form.date)) {
      nextErrors.date = 'Select a valid expense date (YYYY-MM-DD).';
    }
    if (!form.paidBy.trim()) nextErrors.paidBy = 'Enter who paid this expense.';
    if (!form.paidFor.trim()) nextErrors.paidFor = 'Enter who or what this was paid for.';

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSave = async () => {
    if (submitLockRef.current || saving) return;
    if (!validate()) {
      Alert.alert('Missing or invalid details', 'Please review the highlighted fields before saving.');
      return;
    }

    submitLockRef.current = true;
    setSaving(true);

    try {
      let receiptUrl: string | null = form.receipt ? form.receipt.trim() : null;

      if (receiptLocal) {
        setUploadingReceipt(true);
        try {
          const uploaded = await api.uploadReceipt(
            receiptLocal.uri,
            receiptLocal.fileName || `receipt-${Date.now()}.jpg`,
            receiptLocal.mimeType || 'image/jpeg',
          );
          receiptUrl = uploaded.url;
        } finally {
          setUploadingReceipt(false);
        }
      }

      if (
        receiptUrl &&
        /^(file|content|ph|assets-library):/i.test(receiptUrl)
      ) {
        throw new Error('Temporary device file path cannot be saved. Please re-upload the receipt.');
      }

      const payload: ExpenseInput = {
        project: form.project.trim(),
        amount: Math.round(Number(form.amount) * 100) / 100,
        date: form.date,
        paymentType: form.paymentType,
        category: form.category,
        paidBy: form.paidBy.trim(),
        paidByConsolidated: form.paidByConsolidated.trim(),
        paidFor: form.paidFor.trim(),
        vendor: form.vendor.trim(),
        description: form.description.trim(),
        receipt: receiptUrl,
      };

      const saved = editing
        ? await api.updateExpense(editing.id, payload)
        : await api.createExpense(payload);

      onSaved(editing ? 'updated' : 'created', saved);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save expense. Check your backend connection.';
      Alert.alert('Save failed', msg);
    } finally {
      setSaving(false);
      submitLockRef.current = false;
    }
  };

  const receiptPreviewUri = receiptLocal?.uri || resolveReceiptUrl(form.receipt);
  const receiptPreviewSource = receiptLocal?.uri
    ? { uri: receiptLocal.uri }
    : receiptPreviewUri
      ? getReceiptImageSource(receiptPreviewUri)
      : null;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Pressable onPress={onClose} style={styles.iconBtn} disabled={saving}>
            <Ionicons name="close" size={23} color="#211F3D" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{editing ? 'Edit Expense' : 'Add New Expense'}</Text>
            <Text style={styles.subtitle}>
              {editing ? `Updating record #${editing.id}` : 'Record a shared company expense transaction'}
            </Text>
          </View>
          <View style={{ width: 38 }} />
        </View>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={[styles.amountCard, errors.amount && styles.amountCardError]}>
              <Text style={styles.amountLabel}>EXPENSE AMOUNT (INR) *</Text>
              <View style={styles.amountRow}>
                <Text style={styles.rupee}>₹</Text>
                <TextInput
                  value={form.amount}
                  onChangeText={(v) => setField('amount', sanitizeDecimalInput(v))}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor="#B5B0EC"
                  style={styles.amountInput}
                />
              </View>
              <Text style={styles.amountHint}>
                {errors.amount ? errors.amount : 'Enter positive amount in Indian Rupees'}
              </Text>
            </View>

            <FormField label="Project Name" required error={errors.project}>
              <TextInput
                value={form.project}
                onChangeText={(v) => setField('project', v)}
                placeholder="Enter new or select existing project"
                placeholderTextColor="#9AA1B2"
                style={[styles.input, errors.project && styles.inputError]}
              />
              {existingProjects.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.suggestionRow}>
                  {existingProjects.map((proj) => {
                    const active = form.project.trim() === proj;
                    return (
                      <Pressable
                        key={proj}
                        onPress={() => setField('project', proj)}
                        style={[styles.suggestionChip, active && styles.suggestionChipActive]}
                      >
                        <Text style={[styles.suggestionText, active && styles.suggestionTextActive]}>{proj}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}
            </FormField>

            <FormField label="Expense Date" required error={errors.date}>
              <SelectButton
                value={isValidDateString(form.date) ? `${formatDisplayDate(form.date)}  (${form.date})` : ''}
                placeholder="Select date"
                icon="calendar-outline"
                onPress={() => setDateModalOpen(true)}
              />
            </FormField>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <FormField label="Payment Type" required>
                  <SelectButton
                    value={form.paymentType}
                    icon="card-outline"
                    onPress={() =>
                      setPicker({
                        title: 'Select Payment Type',
                        options: [...PAYMENT_TYPES],
                        value: form.paymentType,
                        onSelect: (val) => setField('paymentType', val),
                      })
                    }
                  />
                </FormField>
              </View>
              <View style={{ flex: 1 }}>
                <FormField label="Category" required>
                  <SelectButton
                    value={form.category}
                    icon="pricetag-outline"
                    onPress={() =>
                      setPicker({
                        title: 'Select Category',
                        options: [...CATEGORIES],
                        value: form.category,
                        onSelect: (val) => setField('category', val),
                      })
                    }
                  />
                </FormField>
              </View>
            </View>

            <FormField label="Paid By" required error={errors.paidBy}>
              <TextInput
                value={form.paidBy}
                onChangeText={(v) => setField('paidBy', v)}
                placeholder="Employee or person who paid"
                placeholderTextColor="#9AA1B2"
                style={[styles.input, errors.paidBy && styles.inputError]}
              />
              {knownPayers.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.suggestionRow}>
                  {knownPayers.slice(0, 8).map((person) => (
                    <Pressable
                      key={person}
                      onPress={() => setField('paidBy', person)}
                      style={[styles.suggestionChip, form.paidBy.trim() === person && styles.suggestionChipActive]}
                    >
                      <Text style={[styles.suggestionText, form.paidBy.trim() === person && styles.suggestionTextActive]}>
                        {person}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
            </FormField>

            <FormField label="Paid For" required error={errors.paidFor}>
              <TextInput
                value={form.paidFor}
                onChangeText={(v) => setField('paidFor', v)}
                placeholder="Employee, project, department or purpose"
                placeholderTextColor="#9AA1B2"
                style={[styles.input, errors.paidFor && styles.inputError]}
              />
            </FormField>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <FormField label="Vendor / Payee">
                  <TextInput
                    value={form.vendor}
                    onChangeText={(v) => setField('vendor', v)}
                    placeholder="Supplier / shop name"
                    placeholderTextColor="#9AA1B2"
                    style={styles.input}
                  />
                </FormField>
              </View>
              <View style={{ flex: 1 }}>
                <FormField label="Consolidated Paid By">
                  <TextInput
                    value={form.paidByConsolidated}
                    onChangeText={(v) => setField('paidByConsolidated', v)}
                    placeholder="Optional group name"
                    placeholderTextColor="#9AA1B2"
                    style={styles.input}
                  />
                </FormField>
              </View>
            </View>

            <FormField label="Description">
              <TextInput
                value={form.description}
                onChangeText={(v) => setField('description', v)}
                placeholder="Explain the business purpose of this expense..."
                placeholderTextColor="#9AA1B2"
                multiline
                style={[styles.input, styles.textArea]}
              />
            </FormField>

            <FormField label="Receipt Attachment" error={errors.receipt}>
              <View style={styles.receiptActions}>
                <Pressable onPress={() => chooseReceipt('gallery')} style={styles.receiptBtn}>
                  <Ionicons name="images-outline" size={18} color="#5145C8" />
                  <Text style={styles.receiptBtnText}>{receiptPreviewUri ? 'Replace (Gallery)' : 'Gallery'}</Text>
                </Pressable>
                <Pressable onPress={() => chooseReceipt('camera')} style={styles.receiptBtn}>
                  <Ionicons name="camera-outline" size={18} color="#5145C8" />
                  <Text style={styles.receiptBtnText}>{receiptPreviewUri ? 'Retake (Camera)' : 'Camera'}</Text>
                </Pressable>
              </View>

              {receiptPreviewSource ? (
                <View style={styles.previewWrap}>
                  <Image source={receiptPreviewSource} style={styles.previewImg} />
                  {scanningReceipt ? (
                    <View style={styles.scanBannerInfo}>
                      <ActivityIndicator size="small" color="#5145C8" />
                      <Text style={styles.scanTextInfo}>Reading amount from receipt...</Text>
                    </View>
                  ) : scanNote ? (
                    <View
                      style={
                        scanNote.tone === 'success'
                          ? styles.scanBannerOk
                          : scanNote.tone === 'warn'
                            ? styles.scanBannerWarn
                            : styles.scanBannerInfo
                      }
                    >
                      <Ionicons
                        name={
                          scanNote.tone === 'success'
                            ? 'checkmark-circle'
                            : scanNote.tone === 'warn'
                              ? 'alert-circle-outline'
                              : 'information-circle-outline'
                        }
                        size={16}
                        color={
                          scanNote.tone === 'success'
                            ? '#14805C'
                            : scanNote.tone === 'warn'
                              ? '#B45309'
                              : '#5145C8'
                        }
                      />
                      <View style={{ flex: 1 }}>
                        <Text
                          style={
                            scanNote.tone === 'success'
                              ? styles.scanTextOk
                              : scanNote.tone === 'warn'
                                ? styles.scanTextWarn
                                : styles.scanTextInfo
                          }
                        >
                          {scanNote.text}
                        </Text>
                        {detectedScanAmount !== null && !ocrAmountConfirmed ? (
                          <Pressable
                            onPress={() => {
                              setOcrAmountConfirmed(true);
                              setErrors((cur) => ({ ...cur, amount: undefined }));
                              setScanNote({
                                tone: 'success',
                                text: `Confirmed ₹${Number(form.amount || detectedScanAmount).toLocaleString('en-IN')} from receipt.`,
                              });
                            }}
                            style={styles.confirmOcrBtn}
                          >
                            <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                            <Text style={styles.confirmOcrText}>
                              Confirm Amount (₹{Number(form.amount || detectedScanAmount).toLocaleString('en-IN')})
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  ) : null}
                  <View style={styles.previewFooter}>
                    <Text style={styles.previewBadge}>
                      {receiptLocal ? 'Ready to upload on save' : 'Uploaded receipt'}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      {receiptLocal ? (
                        <Pressable
                          disabled={scanningReceipt}
                          onPress={() => void scanReceiptAsset(receiptLocal)}
                          style={styles.rescanBtn}
                        >
                          <Ionicons name="scan-outline" size={15} color="#5145C8" />
                          <Text style={styles.rescanText}>Re-scan ₹</Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        onPress={() => {
                          setReceiptLocal(null);
                          setDetectedScanAmount(null);
                          setOcrAmountConfirmed(false);
                          setScanNote(null);
                          setField('receipt', '');
                        }}
                        style={styles.removeBtn}
                      >
                        <Ionicons name="trash-outline" size={15} color="#C81E1E" />
                        <Text style={styles.removeText}>Remove</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              ) : (
                <Text style={styles.helperText}>
                  Optional: Attach a receipt photo (JPG, PNG, or WEBP, max 8 MB). OCR will auto-scan the amount for review before saving.
                </Text>
              )}
            </FormField>

            <Pressable
              disabled={saving}
              onPress={handleSave}
              style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
            >
              {saving ? (
                <>
                  <ActivityIndicator color="#FFFFFF" />
                  <Text style={styles.saveBtnText}>
                    {uploadingReceipt ? 'Uploading receipt...' : editing ? 'Updating expense...' : 'Saving expense...'}
                  </Text>
                </>
              ) : (
                <>
                  <Ionicons name="checkmark-circle-outline" size={20} color="#FFFFFF" />
                  <Text style={styles.saveBtnText}>{editing ? 'Update Expense' : 'Save Expense'}</Text>
                </>
              )}
            </Pressable>

            <Text style={styles.footnote}>
              Fields marked * are required. Data is validated and stored in the shared PostgreSQL database.
            </Text>
          </ScrollView>
        </KeyboardAvoidingView>

        <DatePickerModal
          visible={dateModalOpen}
          title="Select Expense Date"
          value={form.date}
          onSelect={(d) => setField('date', d)}
          onClose={() => setDateModalOpen(false)}
        />

        <PickerModal
          visible={!!picker}
          title={picker?.title || ''}
          options={picker?.options || []}
          value={picker?.value || ''}
          onSelect={(val) => picker?.onSelect(val)}
          onClose={() => setPicker(null)}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F6F7FB' },
  header: {
    minHeight: 66,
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
  title: { color: '#211F3D', fontSize: 17, fontWeight: '800' },
  subtitle: { color: '#8E94A8', fontSize: 11, marginTop: 2 },
  content: { padding: 16, paddingBottom: 40 },
  amountCard: {
    backgroundColor: '#2E2873',
    borderRadius: 18,
    padding: 18,
    marginBottom: 16,
    borderWidth: 2,
    borderColor: '#2E2873',
  },
  amountCardError: { borderColor: '#F87171' },
  amountLabel: { color: '#C6C1FC', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  amountRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  rupee: { color: '#FFFFFF', fontSize: 30, fontWeight: '900', marginRight: 8 },
  amountInput: { color: '#FFFFFF', fontSize: 34, fontWeight: '900', flex: 1, paddingVertical: 4 },
  amountHint: { color: '#C6C1FC', fontSize: 11, marginTop: 4 },
  input: {
    minHeight: 48,
    backgroundColor: '#FFFFFF',
    borderColor: '#DCE0EC',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 12,
    color: '#211F3D',
    fontSize: 14,
  },
  inputError: { borderColor: '#DC2626', backgroundColor: '#FFF8F8' },
  textArea: { minHeight: 92, textAlignVertical: 'top' },
  twoCol: { flexDirection: 'row', gap: 10 },
  suggestionRow: { gap: 7, paddingTop: 8 },
  suggestionChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#F0EEFF',
    borderWidth: 1,
    borderColor: '#E1DDFC',
  },
  suggestionChipActive: { backgroundColor: '#5145C8', borderColor: '#5145C8' },
  suggestionText: { color: '#5145C8', fontSize: 12, fontWeight: '700' },
  suggestionTextActive: { color: '#FFFFFF' },
  receiptActions: { flexDirection: 'row', gap: 10 },
  receiptBtn: {
    flex: 1,
    backgroundColor: '#F0EEFF',
    borderRadius: 12,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 7,
    borderWidth: 1,
    borderColor: '#E2DEFD',
  },
  receiptBtnText: { color: '#5145C8', fontSize: 13, fontWeight: '800' },
  helperText: { color: '#8E94A8', fontSize: 12, marginTop: 8, lineHeight: 17 },
  previewWrap: {
    marginTop: 10,
    padding: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E3E6F0',
    borderRadius: 14,
  },
  previewImg: { width: '100%', height: 190, resizeMode: 'contain', borderRadius: 8, backgroundColor: '#F6F7FB' },
  previewFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F2F3F8',
  },
  previewBadge: { color: '#14805C', fontSize: 12, fontWeight: '700' },
  rescanBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 3 },
  rescanText: { color: '#5145C8', fontSize: 12, fontWeight: '800' },
  scanBannerOk: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  scanTextOk: { flex: 1, color: '#065F46', fontSize: 11, fontWeight: '700', lineHeight: 16 },
  scanBannerWarn: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  scanTextWarn: { color: '#92400E', fontSize: 11, fontWeight: '700', lineHeight: 16 },
  confirmOcrBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
    backgroundColor: '#14805C',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  confirmOcrText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  scanBannerInfo: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F2F0FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  scanTextInfo: { flex: 1, color: '#4338CA', fontSize: 11, fontWeight: '700', lineHeight: 16 },
  removeBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 3 },
  removeText: { color: '#C81E1E', fontSize: 12, fontWeight: '800' },
  saveBtn: {
    backgroundColor: '#5145C8',
    minHeight: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  saveBtnDisabled: { opacity: 0.72 },
  saveBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  footnote: { color: '#8E94A8', fontSize: 11, textAlign: 'center', marginTop: 12, lineHeight: 16 },
});
