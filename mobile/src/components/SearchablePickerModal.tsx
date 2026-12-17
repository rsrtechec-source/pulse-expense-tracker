import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export type SearchableOption = {
  label: string;
  value: string;
  subtitle?: string;
};

export function SearchablePickerModal({
  visible,
  title,
  placeholder = 'Search...',
  options,
  value,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  placeholder?: string;
  options: SearchableOption[];
  value: string;
  onSelect: (selected: string) => void;
  onClose: () => void;
}) {
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    if (!visible) {
      setRawQuery('');
      setDebouncedQuery('');
      return;
    }
  }, [visible]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(rawQuery.trim().toLowerCase());
    }, 180);
    return () => clearTimeout(timer);
  }, [rawQuery]);

  const filtered = useMemo(() => {
    if (!debouncedQuery) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(debouncedQuery) ||
        (opt.subtitle || '').toLowerCase().includes(debouncedQuery),
    );
  }, [options, debouncedQuery]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.handle} />
          <View style={styles.head}>
            <Text style={styles.title}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={22} color="#555B73" />
            </Pressable>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search" size={17} color="#8A91A6" />
            <TextInput
              value={rawQuery}
              onChangeText={setRawQuery}
              placeholder={placeholder}
              placeholderTextColor="#9AA1B2"
              style={styles.searchInput}
              autoCorrect={false}
            />
            {rawQuery ? (
              <Pressable onPress={() => setRawQuery('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color="#9AA1B2" />
              </Pressable>
            ) : null}
          </View>

          <FlatList
            data={filtered}
            keyExtractor={(item) => item.value}
            style={styles.list}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const active = value === item.value;
              return (
                <Pressable
                  onPress={() => {
                    onSelect(item.value);
                    onClose();
                  }}
                  style={styles.option}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.optionText, active && styles.optionActive]} numberOfLines={1}>
                      {item.label}
                    </Text>
                    {item.subtitle ? <Text style={styles.optionSub}>{item.subtitle}</Text> : null}
                  </View>
                  {active ? <Ionicons name="checkmark-circle" size={20} color="#5145C8" /> : null}
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Text style={styles.emptyText}>No matching options found.</Text>
              </View>
            }
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(20,18,44,0.48)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 26,
    maxHeight: '78%',
  },
  handle: { width: 40, height: 4, borderRadius: 3, backgroundColor: '#D6D9E4', alignSelf: 'center', marginBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  title: { color: '#211F3D', fontSize: 17, fontWeight: '800' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F5F6FB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E1E4F0',
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 10,
  },
  searchInput: { flex: 1, color: '#211F3D', fontSize: 14 },
  list: { maxHeight: 340 },
  option: {
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: '#F2F3F8',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 8,
  },
  optionText: { color: '#393B54', fontSize: 14, fontWeight: '600' },
  optionActive: { color: '#5145C8', fontWeight: '800' },
  optionSub: { color: '#8A91A6', fontSize: 11, marginTop: 2 },
  empty: { paddingVertical: 28, alignItems: 'center' },
  emptyText: { color: '#8A91A6', fontSize: 13 },
});
