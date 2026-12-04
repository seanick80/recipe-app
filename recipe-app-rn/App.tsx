import './global.css';

import { NavigationContainer, type NavigationState } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { ShareIntentProvider } from 'expo-share-intent';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { GluestackUIProvider } from './components/ui/gluestack-ui-provider';
import { ShareImportHandler } from './src/components/ShareImportHandler';
import { AuthProvider, useAuth } from './src/contexts/AuthContext';
import { GroceryProvider } from './src/contexts/GroceryContext';
import { SyncProvider } from './src/contexts/SyncContext';
import { debugLog } from './src/lib/debugLog';
import { initDebugLogPersistence } from './src/lib/debugLogInit';
import { navigationRef } from './src/navigation/navigationRef';
import { RootTabs } from './src/navigation/RootTabs';
import { LoginScreen } from './src/screens/LoginScreen';
import { useNavigationTheme, useThemeColors } from './src/theme/colors';

// Make the debug log durable BEFORE anything renders: hydrate pre-crash entries,
// install the SQLite sink, and register the global JS error handler.
initDebugLogPersistence();

/** Deepest active route name in a navigation state tree (the current screen). */
function activeRouteName(state: NavigationState | undefined): string | undefined {
  if (!state || typeof state.index !== 'number') return undefined;
  const route = state.routes[state.index];
  const child = route.state as NavigationState | undefined;
  return child ? activeRouteName(child) : route.name;
}

/** Breadcrumb: record the active route so a crash trail shows where we were. */
function logRouteChange(state: NavigationState | undefined): void {
  const name = activeRouteName(state);
  if (name) debugLog.log('nav', name);
}

/**
 * Auth gate: block on the initial session restore, show the login screen when
 * signed out, otherwise render the tab shell. A non-blocking banner surfaces
 * `needsReauth` (background validation/refresh failed) without kicking the user
 * out of their local view.
 */
function AppContent() {
  const colors = useThemeColors();
  const navigationTheme = useNavigationTheme();
  const { status, needsReauth } = useAuth();

  if (status === 'loading') {
    return (
      <View className="flex-1 items-center justify-center bg-card">
        <ActivityIndicator size="large" color={colors.foreground} />
      </View>
    );
  }

  if (status === 'unauthenticated') {
    return <LoginScreen />;
  }

  return (
    <View className="flex-1">
      {needsReauth ? (
        <View className="bg-warning-soft px-4 py-2">
          <Text className="text-center text-xs text-warning-foreground">
            Your session needs attention — sign in again from Settings.
          </Text>
        </View>
      ) : null}
      <View className="flex-1">
        <GroceryProvider>
          <SyncProvider>
            <NavigationContainer ref={navigationRef} theme={navigationTheme} onStateChange={logRouteChange}>
              <RootTabs />
            </NavigationContainer>
            {/* Route Android/iOS shares into the import review flow. Mounted
                here so the navigation ref is live; works for guests too. */}
            <ShareImportHandler />
          </SyncProvider>
        </GroceryProvider>
      </View>
    </View>
  );
}

export default function App() {
  return (
    <ShareIntentProvider>
      <SafeAreaProvider>
        <GluestackUIProvider mode="system">
          <AuthProvider>
            <AppContent />
            <StatusBar style="auto" />
          </AuthProvider>
        </GluestackUIProvider>
      </SafeAreaProvider>
    </ShareIntentProvider>
  );
}
