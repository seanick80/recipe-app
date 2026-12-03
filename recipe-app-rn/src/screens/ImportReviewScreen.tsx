import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { useSync } from '../contexts/SyncContext';
import { describeReimportChanges, importedRecipeToDraft, mergeReimport } from '../lib/recipeImport';
import type { RecipesStackParamList } from '../navigation/RecipesStack';
import { localToDraft } from '../sync/recipeDraft';

type Props = NativeStackScreenProps<RecipesStackParamList, 'ImportReview'>;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="mt-6">
      <Text className="mb-2 text-xs font-semibold uppercase tracking-wide text-app-text-muted">{title}</Text>
      {children}
    </View>
  );
}

/** A label/value row, mirroring the SwiftUI `LabeledContent` rows in the review sheet. */
function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-start justify-between border-b border-app-border-subtle py-2">
      <Text className="mr-4 text-sm text-app-text-secondary">{label}</Text>
      <Text className="flex-1 text-right text-sm text-app-text-primary" numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

/**
 * Reviews a recipe parsed from a URL before it is saved — a React Native port
 * of the SwiftUI `ImportReviewView`. Receives the already-parsed
 * {@link ImportedRecipe} via route params (the manual "Import from URL" flow
 * parses it on the list screen; future share entry points will navigate here
 * the same way). "Discard" pops back; "Import" builds the create draft via
 * {@link importedRecipeToDraft}, saves through the offline-first store
 * ({@link useSync}.createRecipe), and replaces this screen with the new
 * recipe's detail view.
 *
 * Re-import mode (`replaceLocalId` set, from the detail screen): the parse is
 * merged onto the saved recipe via {@link mergeReimport}, a "Changes" section
 * lists old → new ({@link describeReimportChanges}), and "Replace" confirms then
 * updates the existing recipe and pops back to its detail view.
 */
export function ImportReviewScreen({ route, navigation }: Props) {
  const { recipe, replaceLocalId } = route.params;
  const { createRecipe, updateRecipe, getByLocalId } = useSync();
  const [saving, setSaving] = useState(false);

  const existing = replaceLocalId ? getByLocalId(replaceLocalId) : undefined;
  const reimport = useMemo(() => {
    if (!existing) return null;
    const before = localToDraft(existing);
    const merged = mergeReimport(before, recipe);
    return { merged, changes: describeReimportChanges(before, merged) };
  }, [existing, recipe]);

  const onImport = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const draft = importedRecipeToDraft(recipe);
      const localId = await createRecipe(draft);
      // Replace the review with the detail so Back returns to the list, not here.
      navigation.replace('RecipeDetail', { localId, name: draft.name });
    } catch {
      setSaving(false); // stay on the review so the user can retry
    }
  }, [saving, recipe, createRecipe, navigation]);

  const onReplace = useCallback(() => {
    if (saving || !replaceLocalId || !reimport) return;
    Alert.alert(
      'Replace recipe content?',
      'Ingredients and instructions will be overwritten with the version from the source page. Your name, notes, tags, and favorite are kept.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Replace',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            try {
              await updateRecipe(replaceLocalId, reimport.merged);
              navigation.goBack(); // back to the (now refreshed) detail view
            } catch {
              setSaving(false);
              Alert.alert('Could not save', 'Something went wrong updating the recipe. Try again.');
            }
          },
        },
      ],
    );
  }, [saving, replaceLocalId, reimport, updateRecipe, navigation]);

  const isReplace = replaceLocalId !== undefined;
  const canSave = !saving && (!isReplace || (reimport !== null && reimport.changes.length > 0));
  const saveLabel = isReplace ? (saving ? 'Replacing…' : 'Replace') : saving ? 'Importing…' : 'Import';

  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: () => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isReplace ? 'Cancel re-import' : 'Discard import'}
          onPress={() => navigation.goBack()}
          className="active:opacity-60"
        >
          <Text className="text-base text-app-text-secondary">{isReplace ? 'Cancel' : 'Discard'}</Text>
        </Pressable>
      ),
      headerRight: () => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isReplace ? 'Replace recipe' : 'Import recipe'}
          disabled={!canSave}
          onPress={isReplace ? onReplace : onImport}
          className="active:opacity-60"
        >
          <Text className={canSave ? 'text-base font-semibold text-app-primary' : 'text-base text-app-text-muted'}>
            {saveLabel}
          </Text>
        </Pressable>
      ),
    });
  }, [navigation, onImport, onReplace, isReplace, canSave, saveLabel]);

  const detail: { label: string; value: string }[] = [
    { label: 'Name', value: recipe.title },
    recipe.cuisine.trim() ? { label: 'Cuisine', value: recipe.cuisine } : null,
    recipe.course.trim() ? { label: 'Course', value: recipe.course } : null,
    recipe.servings != null ? { label: 'Servings', value: String(recipe.servings) } : null,
    recipe.prepTimeMinutes != null ? { label: 'Prep Time', value: `${recipe.prepTimeMinutes} min` } : null,
    recipe.cookTimeMinutes != null ? { label: 'Cook Time', value: `${recipe.cookTimeMinutes} min` } : null,
    recipe.sourceURL.trim() ? { label: 'Source', value: recipe.sourceURL } : null,
  ].filter((r): r is { label: string; value: string } => r !== null);

  return (
    <ScrollView className="flex-1 bg-app-surface" contentContainerStyle={{ padding: 16 }}>
      {isReplace ? (
        <Section title="Changes">
          {!reimport ? (
            <Text className="text-base text-app-text-secondary">The saved recipe is no longer available.</Text>
          ) : reimport.changes.length === 0 ? (
            <Text className="text-base text-app-text-secondary">
              The source page matches the saved recipe — nothing to update.
            </Text>
          ) : (
            reimport.changes.map((c) => <Row key={c.label} label={c.label} value={`${c.before} → ${c.after}`} />)
          )}
        </Section>
      ) : null}

      <Section title={isReplace ? 'From source page' : 'Recipe'}>
        {detail.map((r) => (
          <Row key={r.label} label={r.label} value={r.value} />
        ))}
      </Section>

      <Section title={`Ingredients (${recipe.ingredients.length})`}>
        {recipe.ingredients.map((ing, i) => (
          <View key={i} className="flex-row py-1">
            <Text className="mr-2 text-app-text-muted">•</Text>
            <Text className="flex-1 text-base text-app-text-body">{ing}</Text>
          </View>
        ))}
      </Section>

      {recipe.instructions.length > 0 ? (
        <Section title={`Instructions (${recipe.instructions.length} steps)`}>
          {recipe.instructions.map((step, i) => (
            <View key={i} className="flex-row py-1">
              <Text className="mr-2 w-6 text-right text-app-text-muted">{i + 1}.</Text>
              <Text className="flex-1 text-base text-app-text-body">{step}</Text>
            </View>
          ))}
        </Section>
      ) : null}
    </ScrollView>
  );
}
