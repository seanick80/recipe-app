// App-facing theme API. The palette itself lives in
// components/ui/gluestack-ui-provider/config.ts (single source of truth).
// - In markup, prefer classes: `bg-card text-foreground border-border`.
// - For props that need a raw color, `const colors = useThemeColors()`.
import { DarkTheme, DefaultTheme, type Theme } from '@react-navigation/native';
import { useColorScheme } from 'nativewind';
import {
  getPalette,
  useGluestackColors,
  type GluestackColors,
} from '../../components/ui/gluestack-ui-provider/useGluestackColors';

export type ThemeColors = GluestackColors;

export const useThemeColors: () => ThemeColors = useGluestackColors;

/** React Navigation theme (headers, tab bar, card background) for a mode. */
export function buildNavigationTheme(mode: 'light' | 'dark'): Theme {
  const c = getPalette(mode);
  const base = mode === 'dark' ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: c.primary,
      background: c.background,
      card: c.card,
      text: c.foreground,
      border: c.border,
      notification: c.destructive,
    },
  };
}

const navigationThemes = { light: buildNavigationTheme('light'), dark: buildNavigationTheme('dark') };

export function useNavigationTheme(): Theme {
  const { colorScheme } = useColorScheme();
  return navigationThemes[colorScheme === 'dark' ? 'dark' : 'light'];
}
