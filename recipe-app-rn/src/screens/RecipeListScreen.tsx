import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useThemeColors } from '../theme/colors';
import { useAuth } from '../contexts/AuthContext';
import { useSync } from '../contexts/SyncContext';
import { ALL_CHIP, filterRecipes, recipeFilterChips } from '../lib/recipeFilter';
import { fetchAndParseRecipe } from '../lib/recipeImport';
import { totalTimeMinutes } from '../lib/recipeFormat';
import type { RecipesStackParamList } from '../navigation/RecipesStack';
import type { LocalRecipe } from '../sync/types';

type Props = NativeStackScreenProps<RecipesStackParamList, 'RecipesHome'>;

function RecipeRow({
  recipe,
  onPress,
  onLongPress,
}: {
  recipe: LocalRecipe;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const colors = useThemeColors();
  const meta = [
    recipe.course.trim() || recipe.cuisine.trim() || null,
    totalTimeMinutes(recipe) > 0 ? `${totalTimeMinutes(recipe)} min` : null,
    recipe.servings > 0 ? `Serves ${recipe.servings}` : null,
  ].filter((s): s is string => s !== null);
  const initial = recipe.name.trim().charAt(0).toUpperCase() || '?';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Long-press to delete"
      onPress={onPress}
      onLongPress={onLongPress}
      className="flex-row items-center rounded-2xl bg-card p-3.5 active:opacity-80"
      style={CARD_SHADOW}
    >
      <View className="h-14 w-14 items-center justify-center rounded-xl bg-primary-soft">
        <Text className="text-xl font-bold text-primary-soft-foreground">{initial}</Text>
      </View>
      <View className="ml-3.5 flex-1">
        <View className="flex-row items-center">
          <Text className="shrink text-base font-semibold text-foreground" numberOfLines={1}>
            {recipe.name}
          </Text>
          {recipe.is_favorite ? (
            <Ionicons
              name="star"
              size={14}
              color={colors.warning}
              style={{ marginLeft: 6 }}
              accessibilityLabel="Favorite"
            />
          ) : null}
          {recipe.needsSync ? (
            <Ionicons
              name="cloud-upload-outline"
              size={14}
              color={colors.subtleForeground}
              style={{ marginLeft: 6 }}
              accessibilityLabel="Not synced yet"
            />
          ) : null}
        </View>
        {meta.length > 0 ? (
          <Text className="mt-1 text-sm text-muted-foreground" numberOfLines={1}>
            {meta.join(' · ')}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.subtleForeground} />
    </Pressable>
  );
}

// Soft lift for cards; invisible (and harmless) on the dark ground.
const CARD_SHADOW = {
  shadowColor: '#111a14',
  shadowOpacity: 0.06,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 3 },
} as const;

function FilterChips({
  chips,
  active,
  onSelect,
}: {
  chips: string[];
  active: string;
  onSelect: (chip: string) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
    >
      {chips.map((chip) => {
        const selected = chip === active;
        return (
          <Pressable
            key={chip}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onSelect(chip)}
            className={`h-9 justify-center rounded-full border px-4 active:opacity-70 ${
              selected ? 'border-primary bg-primary' : 'border-border bg-card'
            }`}
          >
            <Text
              className={`text-sm font-semibold ${selected ? 'text-primary-foreground' : 'text-foreground'}`}
            >
              {chip}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function ListGap() {
  return <View className="h-3" />;
}

function CenteredMessage({ children }: { children: React.ReactNode }) {
  return <View className="flex-1 items-center justify-center px-8">{children}</View>;
}

/**
 * Offline-first recipe list (Phase 3). Reads exclusively from the local store
 * via {@link useSync}; pull-to-refresh triggers a server sync. Guests see a gate
 * (no token, no sync). Banners surface a non-fatal sync error and any unpushed
 * writes without blocking the local view.
 */
export function RecipeListScreen({ navigation }: Props) {
  const colors = useThemeColors();
  const { token, isGuest } = useAuth();
  const { recipes, initializing, error, hasWriteFailures, syncNow, deleteRecipe } = useSync();

  const authed = !!token && !isGuest;

  // Search (native header search bar) + filter chips.
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState(ALL_CHIP);
  const chips = useMemo(() => recipeFilterChips(recipes), [recipes]);
  // A chip can disappear (e.g. last favorite un-starred): fall back to All.
  const activeChip = chips.includes(chip) ? chip : ALL_CHIP;
  const visibleRecipes = useMemo(
    () => filterRecipes(recipes, query, activeChip),
    [recipes, query, activeChip],
  );

  // Pull-to-refresh spinner state, kept local + distinct from the context's
  // global `syncing` flag. The RefreshControl must only spin for a refresh the
  // user actually pulled — binding it to background syncs (app foreground /
  // post-write / initial load) left the spinner stranded when the tab regained
  // focus mid-sync, clearing only on a manual pull. It always resets when the
  // sync settles (success or error).
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await syncNow();
    } finally {
      setRefreshing(false);
    }
  }, [syncNow]);

  // "Import from URL" prompt state.
  const [importVisible, setImportVisible] = useState(false);
  const [importUrl, setImportUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const openImport = useCallback(() => {
    setImportUrl('');
    setImportError(null);
    setImporting(false);
    setImportVisible(true);
  }, []);

  const closeImport = useCallback(() => {
    if (importing) return;
    setImportVisible(false);
  }, [importing]);

  // Fetch + parse the entered URL, then hand the parsed recipe to the shared
  // ImportReview step (the same target the future share entry points will use).
  const runImport = useCallback(async () => {
    if (importing) return;
    setImporting(true);
    setImportError(null);
    const result = await fetchAndParseRecipe(importUrl);
    setImporting(false);
    if (result.success) {
      setImportVisible(false);
      navigation.navigate('ImportReview', { recipe: result.recipe });
    } else {
      setImportError(result.message);
    }
  }, [importing, importUrl, navigation]);

  // Header actions: "Import from URL" + "+" to create, and the native search
  // bar (authenticated users only — guests see a sign-in gate).
  useLayoutEffect(() => {
    navigation.setOptions({
      headerSearchBarOptions: authed
        ? {
            placeholder: 'Search recipes, ingredients',
            hideWhenScrolling: false,
            onChangeText: (e) => setQuery(e.nativeEvent.text),
            onCancelButtonPress: () => setQuery(''),
          }
        : undefined,
      headerRight: authed
        ? () => (
            <View className="flex-row items-center">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Import recipe from URL"
                onPress={openImport}
                className="mr-4 active:opacity-60"
              >
                <Ionicons name="link" size={24} color={colors.primary} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="New recipe"
                onPress={() => navigation.navigate('RecipeEdit', {})}
                className="h-8 w-8 items-center justify-center rounded-full bg-primary active:opacity-70"
              >
                <Ionicons name="add" size={22} color={colors.primaryForeground} />
              </Pressable>
            </View>
          )
        : undefined,
    });
  }, [navigation, authed, openImport, colors]);

  const confirmDelete = useCallback(
    (recipe: LocalRecipe) => {
      Alert.alert('Delete recipe?', `“${recipe.name}” will be removed.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void deleteRecipe(recipe.localId) },
      ]);
    },
    [deleteRecipe],
  );

  if (isGuest || !token) {
    return (
      <CenteredMessage>
        <Text className="text-center text-base text-muted-foreground">
          Sign in to browse recipes from the server.
        </Text>
      </CenteredMessage>
    );
  }

  if (initializing) {
    return (
      <CenteredMessage>
        <ActivityIndicator size="large" color={colors.foreground} />
      </CenteredMessage>
    );
  }

  return (
    <>
      <FlatList
        data={visibleRecipes}
        keyExtractor={(item) => item.localId}
        // Lets the large title collapse and sit above the content on iOS.
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        // Banners live in the list header (not above the list) so the iOS large
        // title still collapses — it needs the scroll view as the first child.
        ListHeaderComponent={
          <>
            {error ? (
              <View className="mb-3 rounded-xl bg-destructive-soft px-4 py-2.5">
                <Text className="text-center text-xs text-destructive">{error}</Text>
              </View>
            ) : hasWriteFailures ? (
              <View className="mb-3 rounded-xl bg-warning-soft px-4 py-2.5">
                <Text className="text-center text-xs text-warning-foreground">
                  Some changes haven’t synced yet — will retry.
                </Text>
              </View>
            ) : null}
            {chips.length > 1 ? <FilterChips chips={chips} active={activeChip} onSelect={setChip} /> : null}
          </>
        }
        ItemSeparatorComponent={ListGap}
        renderItem={({ item }) => (
          <RecipeRow
            recipe={item}
            onPress={() =>
              navigation.navigate('RecipeDetail', { localId: item.localId, name: item.name })
            }
            onLongPress={() => confirmDelete(item)}
          />
        )}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={
          <CenteredMessage>
            <Text className="text-center text-base text-muted-foreground">
              {recipes.length === 0 ? 'No recipes yet. Pull down to sync.' : 'No recipes match.'}
            </Text>
          </CenteredMessage>
        }
        contentContainerStyle={
          visibleRecipes.length === 0
            ? { flexGrow: 1, padding: 16 }
            : { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 }
        }
      />
      <Modal visible={importVisible} transparent animationType="fade" onRequestClose={closeImport}>
        <KeyboardAvoidingView
          className="flex-1 justify-center bg-black/40 px-6"
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View className="rounded-2xl bg-card p-5">
            <Text className="text-lg font-semibold text-foreground">Import from URL</Text>
            <Text className="mt-1 text-sm text-muted-foreground">
              Paste a link to a recipe page and we’ll pull out the ingredients and steps.
            </Text>
            <TextInput
              value={importUrl}
              onChangeText={(t) => {
                setImportUrl(t);
                if (importError) setImportError(null);
              }}
              placeholder="https://…"
              placeholderTextColor={colors.subtleForeground}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={!importing}
              onSubmitEditing={() => void runImport()}
              className="mt-4 rounded-lg border border-input px-3 py-3 text-base text-foreground"
            />
            {importError ? <Text className="mt-2 text-sm text-destructive">{importError}</Text> : null}
            <View className="mt-5 flex-row justify-end">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel import"
                disabled={importing}
                onPress={closeImport}
                className="mr-6 active:opacity-60"
              >
                <Text className={importing ? 'text-base text-subtle-foreground' : 'text-base text-muted-foreground'}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Fetch recipe"
                disabled={importing || importUrl.trim().length === 0}
                onPress={() => void runImport()}
                className="flex-row items-center active:opacity-60"
              >
                {importing ? <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 6 }} /> : null}
                <Text
                  className={
                    importing || importUrl.trim().length === 0
                      ? 'text-base text-subtle-foreground'
                      : 'text-base font-semibold text-primary'
                  }
                >
                  {importing ? 'Fetching…' : 'Import'}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
