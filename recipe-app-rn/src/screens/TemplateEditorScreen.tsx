import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { UnitPicker } from '../components/UnitPicker';
import { useGrocery } from '../contexts/GroceryContext';
import type { TemplateItem } from '../grocery/types';
import { newLocalId } from '../lib/ids';
import type { ShoppingStackParamList } from '../navigation/ShoppingStack';
import { useThemeColors } from '../theme/colors';

type Props = NativeStackScreenProps<ShoppingStackParamList, 'TemplateEditor'>;

/** Editable staple row (quantity as a string buffer for decimal input). */
type Row = { id: string; name: string; quantityText: string; unit: string; category: string };

function toRow(item: TemplateItem): Row {
  return {
    id: item.id,
    name: item.name,
    quantityText: item.quantity > 0 ? String(item.quantity) : '',
    unit: item.unit,
    category: item.category || 'Other',
  };
}

/**
 * Edit a shopping template's staples (Phase 4 slice 3b) — port of SwiftUI
 * `TemplateEditorView`. Add/remove rows; Save writes back via
 * {@link useGrocery} `setTemplateItems` (blank-named rows dropped, order = index).
 */
export function TemplateEditorScreen({ route, navigation }: Props) {
  const colors = useThemeColors();
  const { templateId } = route.params;
  const { templates, setTemplateItems } = useGrocery();
  const template = templates.find((t) => t.id === templateId);

  const initial = useMemo<Row[]>(() => (template ? template.items.map(toRow) : []), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [rows, setRows] = useState<Row[]>(initial);
  const [saving, setSaving] = useState(false);

  const setRow = useCallback((index: number, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }, []);
  const addRow = useCallback(() => {
    setRows((rs) => [...rs, { id: newLocalId(), name: '', quantityText: '', unit: '', category: 'Other' }]);
  }, []);
  const removeRow = useCallback((index: number) => {
    setRows((rs) => rs.filter((_, i) => i !== index));
  }, []);

  const onSave = useCallback(async () => {
    setSaving(true);
    const items: TemplateItem[] = rows
      .filter((r) => r.name.trim().length > 0)
      .map((r, index) => ({
        id: r.id,
        name: r.name.trim(),
        quantity: parseFloat(r.quantityText) || 1,
        unit: r.unit.trim(),
        category: r.category || 'Other',
        sortOrder: index,
      }));
    await setTemplateItems(templateId, items);
    navigation.goBack();
  }, [rows, setTemplateItems, templateId, navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: template?.name ?? 'Staples',
      headerLeft: () => (
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={() => navigation.goBack()}>
          <Text className="text-base text-muted-foreground">Cancel</Text>
        </Pressable>
      ),
      headerRight: () => (
        <Pressable accessibilityRole="button" disabled={saving} onPress={onSave}>
          <Text className="text-base font-semibold text-primary">Save</Text>
        </Pressable>
      ),
    });
  }, [navigation, onSave, saving, template?.name]);

  return (
    <ScrollView className="flex-1 bg-background" contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Text className="mb-3 text-sm text-muted-foreground">
        Reusable staples you can add to any list in one tap.
      </Text>

      {rows.map((row, index) => (
        <View key={row.id} className="mb-2 flex-row items-center rounded-lg border border-border bg-card p-2">
          <TextInput
            value={row.quantityText}
            onChangeText={(t) => setRow(index, { quantityText: t })}
            placeholder="Qty"
            placeholderTextColor={colors.subtleForeground}
            keyboardType="decimal-pad"
            className="mr-2 w-14 rounded border border-border px-2 py-1.5 text-base text-foreground"
          />
          <View className="mr-2 w-20">
            <UnitPicker value={row.unit} onChange={(u) => setRow(index, { unit: u })} context="shopping" />
          </View>
          <TextInput
            value={row.name}
            onChangeText={(t) => setRow(index, { name: t })}
            placeholder="staple"
            placeholderTextColor={colors.subtleForeground}
            className="flex-1 rounded border border-border px-2 py-1.5 text-base text-foreground"
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Remove" onPress={() => removeRow(index)} className="ml-2 active:opacity-50">
            <Ionicons name="close-circle" size={22} color={colors.destructive} />
          </Pressable>
        </View>
      ))}

      <Pressable accessibilityRole="button" onPress={addRow} className="mt-2 flex-row items-center active:opacity-60">
        <Ionicons name="add-circle-outline" size={22} color={colors.primary} />
        <Text className="ml-1 font-semibold text-primary">Add staple</Text>
      </Pressable>
    </ScrollView>
  );
}
