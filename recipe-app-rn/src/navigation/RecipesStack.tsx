import { createNativeStackNavigator } from '@react-navigation/native-stack';

import type { ImportedRecipe } from '../lib/recipeSchemaParser';
import { ImportReviewScreen } from '../screens/ImportReviewScreen';
import { RecipeDetailScreen } from '../screens/RecipeDetailScreen';
import { RecipeEditScreen } from '../screens/RecipeEditScreen';
import { RecipeListScreen } from '../screens/RecipeListScreen';
import { useThemeColors } from '../theme/colors';

/** Route params for the Recipes tab's native stack. */
export type RecipesStackParamList = {
  RecipesHome: undefined;
  RecipeDetail: { localId: string; name: string };
  /** `localId` present = edit an existing recipe; absent = create a new one. */
  RecipeEdit: { localId?: string };
  /**
   * Review a recipe parsed from a URL before saving. This is the shared target
   * for the manual "Import from URL" flow and, in a later phase, the platform
   * share entry points (iOS Share Extension / Android share-intent), which will
   * navigate here with an already-parsed recipe.
   */
  ImportReview: {
    recipe: ImportedRecipe;
    /**
     * Re-import mode: the saved recipe this parse would refresh (from the detail
     * screen's "Re-import from source"). The review then shows an old-vs-new
     * diff and saves with "Replace" (update) instead of "Import" (create).
     */
    replaceLocalId?: string;
  };
};

const Stack = createNativeStackNavigator<RecipesStackParamList>();

export function RecipesStack() {
  const colors = useThemeColors();
  // List + detail headers blend into the screen ground (no hairline), per the
  // Fresh Market design; editor/review screens keep the default card header.
  const blendedHeader = {
    headerStyle: { backgroundColor: colors.background },
    headerShadowVisible: false,
  };
  return (
    <Stack.Navigator>
      <Stack.Screen
        name="RecipesHome"
        component={RecipeListScreen}
        options={{
          ...blendedHeader,
          title: 'Recipes',
          headerLargeTitle: true,
          headerLargeTitleShadowVisible: false,
        }}
      />
      <Stack.Screen
        name="RecipeDetail"
        component={RecipeDetailScreen}
        // The screen renders the name as its own large title; `title` still
        // labels the back button on screens pushed from here.
        options={({ route }) => ({ ...blendedHeader, title: route.params.name, headerTitle: '' })}
      />
      <Stack.Screen
        name="RecipeEdit"
        component={RecipeEditScreen}
        options={{ presentation: 'modal', title: 'Recipe' }}
      />
      <Stack.Screen
        name="ImportReview"
        component={ImportReviewScreen}
        options={({ route }) => ({ title: route.params.replaceLocalId ? 'Re-import Recipe' : 'Import Recipe' })}
      />
    </Stack.Navigator>
  );
}
