import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, Share, Text, View } from 'react-native';

import { WEB_BASE_URL } from '../config';
import { useSync } from '../contexts/SyncContext';
import {
  formatMinutesShort,
  ingredientParts,
  isHttpUrl,
  parseInstructionSteps,
  parseTags,
  sortedIngredients,
} from '../lib/recipeFormat';
import { fetchAndParseRecipe } from '../lib/recipeImport';
import type { RecipesStackParamList } from '../navigation/RecipesStack';
import { localToDraft } from '../sync/recipeDraft';
import { useThemeColors } from '../theme/colors';

type Props = NativeStackScreenProps<RecipesStackParamList, 'RecipeDetail'>;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="mt-7">
      <Text accessibilityRole="header" className="mb-3 text-lg font-bold text-foreground">
        {title}
      </Text>
      {children}
    </View>
  );
}

function StatTile({ value, label }: { value: string; label: string }) {
  return (
    <View className="flex-1 items-center rounded-2xl bg-card px-1 py-3">
      <Text className="text-lg font-bold text-foreground" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text className="mt-0.5 text-xs text-muted-foreground">{label}</Text>
    </View>
  );
}

function IngredientRow({
  amount,
  label,
  checked,
  last,
  onToggle,
}: {
  amount: string;
  label: string;
  checked: boolean;
  last: boolean;
  onToggle: () => void;
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={[amount, label].filter((s) => s.length > 0).join(' ')}
      onPress={onToggle}
      className={`min-h-12 flex-row items-center px-3.5 py-2.5 active:opacity-70 ${
        last ? '' : 'border-b border-border-subtle'
      }`}
    >
      <View
        className={`h-[22px] w-[22px] items-center justify-center rounded-full border-2 ${
          checked ? 'border-primary bg-primary' : 'border-subtle-foreground'
        }`}
      >
        {checked ? <Ionicons name="checkmark" size={13} color={colors.primaryForeground} /> : null}
      </View>
      {amount.length > 0 ? (
        <Text
          className={`ml-3 w-20 text-base font-semibold ${checked ? 'text-subtle-foreground' : 'text-primary'}`}
        >
          {amount}
        </Text>
      ) : null}
      <Text
        className={`flex-1 text-base ${amount.length > 0 ? '' : 'ml-3'} ${
          checked ? 'text-subtle-foreground line-through' : 'text-foreground'
        }`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Read-only recipe detail (Phase 3). Reads from the local store via
 * {@link useSync} — no network fetch — so it works offline and reflects the
 * last sync. Editing lands in Phase 4.
 */
export function RecipeDetailScreen({ route, navigation }: Props) {
  const colors = useThemeColors();
  const { localId } = route.params;
  const { getByLocalId, deleteRecipe, updateRecipe } = useSync();
  const recipe = getByLocalId(localId);
  const [reimporting, setReimporting] = useState(false);
  // Ingredients ticked off while cooking, keyed "index:text" so an edit or
  // re-import that changes a row drops its tick. Screen-local on
  // purpose: it's a cooking aid, not recipe data, so it never syncs.
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const toggleIngredient = useCallback((key: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  // Re-fetch + re-parse from the source URL, then review old-vs-new on the
  // ImportReview screen (re-import mode) before anything is overwritten.
  const onReimport = useCallback(async () => {
    const url = recipe?.source_url.trim() ?? '';
    if (url.length === 0 || reimporting) return;
    setReimporting(true);
    const result = await fetchAndParseRecipe(url);
    setReimporting(false);
    if (!result.success) {
      Alert.alert('Could not re-import', result.message);
      return;
    }
    navigation.navigate('ImportReview', { recipe: result.recipe, replaceLocalId: localId });
  }, [recipe?.source_url, reimporting, navigation, localId]);

  // Share a public link to the recipe. Sharing makes the recipe publicly
  // viewable (unauthenticated) at ${WEB_BASE_URL}/recipes/{serverId}: on first
  // share we flip is_published=true through the normal update/sync path so it
  // propagates to the server. A recipe with no serverId hasn't synced yet — the
  // public link can't exist, so we block with a clear message.
  const onShare = useCallback(async () => {
    if (!recipe) return;
    if (!recipe.serverId) {
      Alert.alert(
        'Sync required',
        'This recipe hasn’t synced to the cloud yet, so it has no shareable link. Pull to refresh on the recipe list to sync, then try sharing again.',
      );
      return;
    }
    try {
      if (!recipe.is_published) {
        await updateRecipe(localId, { ...localToDraft(recipe), is_published: true });
      }
      const url = `${WEB_BASE_URL}/recipes/${recipe.serverId}`;
      await Share.share({ url, message: `${recipe.name}\n${url}` });
    } catch {
      Alert.alert('Could not share', 'Something went wrong preparing the share link.');
    }
  }, [recipe, localId, updateRecipe]);

  const onDelete = useCallback(() => {
    Alert.alert('Delete recipe?', `“${recipe?.name ?? 'This recipe'}” will be removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteRecipe(localId);
          navigation.goBack();
        },
      },
    ]);
  }, [deleteRecipe, localId, navigation, recipe?.name]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: recipe
        ? () => (
            <View className="flex-row items-center">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Share recipe"
                onPress={onShare}
                className="mr-4 active:opacity-60"
              >
                <Ionicons name="share-outline" size={24} color={colors.primary} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit recipe"
                onPress={() => navigation.navigate('RecipeEdit', { localId })}
                className="mr-4 active:opacity-60"
              >
                <Ionicons name="create-outline" size={24} color={colors.primary} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete recipe"
                onPress={onDelete}
                className="active:opacity-60"
              >
                <Ionicons name="trash-outline" size={22} color={colors.destructive} />
              </Pressable>
            </View>
          )
        : undefined,
    });
  }, [navigation, recipe, localId, onDelete, onShare, colors]);

  if (!recipe) {
    return (
      <View className="flex-1 items-center justify-center bg-card px-8">
        <Text className="text-center text-base text-muted-foreground">This recipe is no longer available.</Text>
      </View>
    );
  }

  const eyebrow = [recipe.course.trim(), recipe.cuisine.trim()].filter((s) => s.length > 0).join(' · ');
  const stats = [
    recipe.prep_time_minutes > 0 ? { label: 'Prep', value: formatMinutesShort(recipe.prep_time_minutes) } : null,
    recipe.cook_time_minutes > 0 ? { label: 'Cook', value: formatMinutesShort(recipe.cook_time_minutes) } : null,
    recipe.servings > 0 ? { label: 'Serves', value: String(recipe.servings) } : null,
    recipe.difficulty.trim() ? { label: 'Level', value: recipe.difficulty.trim() } : null,
  ].filter((s): s is { label: string; value: string } => s !== null);

  const tags = parseTags(recipe.tags);
  const ingredients = sortedIngredients(recipe.ingredients);
  const steps = parseInstructionSteps(recipe.instructions);
  const sourceUrl = recipe.source_url.trim();

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 40 }}
    >
      {eyebrow.length > 0 ? (
        <Text className="text-xs font-semibold uppercase tracking-wider text-primary">{eyebrow}</Text>
      ) : null}
      <Text accessibilityRole="header" className="mt-1.5 text-3xl font-bold leading-9 text-foreground">
        {recipe.name}
      </Text>
      {recipe.summary.trim().length > 0 ? (
        <Text className="mt-2 text-base leading-6 text-muted-foreground">{recipe.summary}</Text>
      ) : null}

      {stats.length > 0 ? (
        <View className="mt-5 flex-row gap-2">
          {stats.map((s) => (
            <StatTile key={s.label} value={s.value} label={s.label} />
          ))}
        </View>
      ) : null}

      {tags.length > 0 ? (
        <View className="mt-4 flex-row flex-wrap gap-2">
          {tags.map((tag) => (
            <Text key={tag} className="rounded-full bg-secondary px-3 py-1 text-xs font-medium text-muted-foreground">
              {tag}
            </Text>
          ))}
        </View>
      ) : null}

      {ingredients.length > 0 ? (
        <Section title="Ingredients">
          <View className="overflow-hidden rounded-2xl bg-card">
            {ingredients.map((ing, i) => {
              const { amount, label } = ingredientParts(ing);
              const tickKey = `${i}:${amount} ${label}`;
              return (
                <IngredientRow
                  key={`${ing.display_order}-${i}`}
                  amount={amount}
                  label={label}
                  checked={checked.has(tickKey)}
                  last={i === ingredients.length - 1}
                  onToggle={() => toggleIngredient(tickKey)}
                />
              );
            })}
          </View>
        </Section>
      ) : null}

      {steps.length > 0 ? (
        <Section title="Instructions">
          {steps.map((step, i) => (
            <View key={i} className={`flex-row ${i > 0 ? 'mt-4' : ''}`}>
              <View className="h-7 w-7 items-center justify-center rounded-full bg-primary-soft">
                <Text className="text-sm font-bold text-primary-soft-foreground">{i + 1}</Text>
              </View>
              <Text className="ml-3 mt-0.5 flex-1 text-base leading-6 text-foreground">{step}</Text>
            </View>
          ))}
        </Section>
      ) : null}

      {sourceUrl.length > 0 ? (
        <Section title="Source">
          <View className="rounded-2xl bg-card p-3.5">
            {isHttpUrl(sourceUrl) ? (
              <>
                <Pressable
                  accessibilityRole="link"
                  onPress={() => Linking.openURL(sourceUrl)}
                  className="flex-row items-center active:opacity-60"
                >
                  <Ionicons name="link" size={16} color={colors.primary} />
                  <Text className="ml-2 flex-1 text-sm text-primary" numberOfLines={1}>
                    {sourceUrl}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Re-import from source"
                  disabled={reimporting}
                  onPress={onReimport}
                  className="mt-3 h-11 flex-row items-center justify-center rounded-xl bg-primary-soft active:opacity-70"
                >
                  {reimporting ? (
                    <ActivityIndicator size="small" color={colors.primarySoftForeground} />
                  ) : (
                    <Ionicons name="refresh" size={16} color={colors.primarySoftForeground} />
                  )}
                  <Text className="ml-1.5 text-sm font-semibold text-primary-soft-foreground">
                    {reimporting ? 'Re-importing…' : 'Re-import from source'}
                  </Text>
                </Pressable>
              </>
            ) : (
              <Text className="text-sm text-muted-foreground">{sourceUrl}</Text>
            )}
          </View>
        </Section>
      ) : null}
    </ScrollView>
  );
}
