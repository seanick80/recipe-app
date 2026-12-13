import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useLayoutEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';

import { UnitPicker } from '../components/UnitPicker';
import { useGrocery } from '../contexts/GroceryContext';
import { MIN_PURCHASES, normalizeKey, reconcileAutoStaples, TOP_N } from '../grocery/autoStaples';
import { stapleCategory } from '../grocery/groceryLogic';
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

/** Rows → manual template items (blank-named rows dropped, order = index). */
function toManualItems(rows: Row[]): TemplateItem[] {
  return rows
    .filter((r) => r.name.trim().length > 0)
    .map((r, index) => ({
      id: r.id,
      name: r.name.trim(),
      quantity: parseFloat(r.quantityText) || 1,
      unit: r.unit.trim(),
      category: stapleCategory(r.name.trim(), r.category),
      sortOrder: index,
      origin: 'manual',
    }));
}

/**
 * Edit a shopping template's staples: hand-entered rows, plus a "From your
 * history" section of `auto` items filled in from purchase history. Keep turns
 * an auto item into a hand-entered one (to edit it); dismiss hides it for good.
 * In Live mode the section recomputes on its own; in Manual mode it changes
 * only on "Refresh from history". Everything is local until Save.
 */
export function TemplateEditorScreen({ route, navigation }: Props) {
  const colors = useThemeColors();
  const { templateId } = route.params;
  const { templates, saveTemplate, topPurchases } = useGrocery();
  const template = templates.find((t) => t.id === templateId);

  // Seeded once from the template; the screen edits local copies until Save.
  const [rows, setRows] = useState<Row[]>(() =>
    (template?.items ?? []).filter((i) => i.origin !== 'auto').map(toRow),
  );
  const [autoItems, setAutoItems] = useState<TemplateItem[]>(() =>
    (template?.items ?? []).filter((i) => i.origin === 'auto'),
  );
  const [dismissedKeys, setDismissedKeys] = useState<string[]>(() => template?.dismissedKeys ?? []);
  const [autoUpdate, setAutoUpdate] = useState(template?.autoUpdate ?? true);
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

  const keepAuto = useCallback((item: TemplateItem) => {
    setAutoItems((items) => items.filter((i) => i.id !== item.id));
    setRows((rs) => [...rs, toRow(item)]);
  }, []);
  const dismissAuto = useCallback((item: TemplateItem) => {
    setAutoItems((items) => items.filter((i) => i.id !== item.id));
    setDismissedKeys((keys) => [...new Set([...keys, normalizeKey(item.name)])]);
  }, []);

  const refreshFromHistory = useCallback(() => {
    const items = reconcileAutoStaples(
      { items: [...toManualItems(rows), ...autoItems], dismissedKeys },
      topPurchases,
      newLocalId,
    );
    setAutoItems(items.filter((i) => i.origin === 'auto'));
  }, [rows, autoItems, dismissedKeys, topPurchases]);

  const onToggleLive = useCallback(
    (live: boolean) => {
      setAutoUpdate(live);
      if (live) refreshFromHistory();
    },
    [refreshFromHistory],
  );

  const onSave = useCallback(async () => {
    setSaving(true);
    await saveTemplate(templateId, {
      items: [...toManualItems(rows), ...autoItems],
      autoUpdate,
      dismissedKeys,
    });
    navigation.goBack();
  }, [rows, autoItems, autoUpdate, dismissedKeys, saveTemplate, templateId, navigation]);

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

      <View className="mt-8 flex-row items-center justify-between">
        <Text className="text-base font-semibold text-foreground">From your history</Text>
        <View className="flex-row items-center">
          <Text className="mr-2 text-sm text-muted-foreground">Auto-update</Text>
          <Switch accessibilityLabel="Auto-update suggestions" value={autoUpdate} onValueChange={onToggleLive} />
        </View>
      </View>
      <Text className="mb-3 mt-1 text-sm text-muted-foreground">
        {autoUpdate
          ? `Your top ${TOP_N} items, updated each time you use Remove Checked.`
          : 'Frozen until you refresh. Turn on Auto-update to keep it current.'}
      </Text>

      {autoItems.length === 0 ? (
        <Text className="mb-2 text-sm italic text-subtle-foreground">
          {`Items you buy at least ${MIN_PURCHASES} times show up here.`}
        </Text>
      ) : (
        autoItems.map((item) => (
          <View key={item.id} className="mb-2 flex-row items-center rounded-lg bg-primary-soft px-3 py-2.5">
            <Ionicons name="time-outline" size={18} color={colors.primary} />
            <Text className="ml-2 flex-1 text-base text-primary-soft-foreground">{item.name}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Keep ${item.name}`}
              onPress={() => keepAuto(item)}
              className="mr-3 active:opacity-50"
            >
              <Text className="font-semibold text-primary">Keep</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Dismiss ${item.name}`}
              onPress={() => dismissAuto(item)}
              className="active:opacity-50"
            >
              <Ionicons name="close" size={20} color={colors.mutedForeground} />
            </Pressable>
          </View>
        ))
      )}

      {!autoUpdate && (
        <Pressable accessibilityRole="button" onPress={refreshFromHistory} className="mt-2 flex-row items-center active:opacity-60">
          <Ionicons name="refresh" size={20} color={colors.primary} />
          <Text className="ml-1 font-semibold text-primary">Refresh from history</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}
