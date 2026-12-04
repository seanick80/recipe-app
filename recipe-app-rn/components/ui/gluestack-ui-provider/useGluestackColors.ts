import { useColorScheme } from 'nativewind';
import { colors } from './config';

/** '--primary-soft-foreground' -> 'primarySoftForeground', at the type level. */
type CamelCase<S extends string> = S extends `${infer Head}-${infer Tail}`
  ? `${Head}${Capitalize<CamelCase<Tail>>}`
  : S;
type ColorName<K> = K extends `--${infer Rest}` ? CamelCase<Rest> : never;

/** Hex value for every palette variable, keyed by camelCase name. */
export type GluestackColors = Record<ColorName<keyof typeof colors.light>, string>;

/** '--primary-foreground' -> 'primaryForeground' */
export function toCamelCase(str: string): string {
  return str.replace(/^--/, '').replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}

/** "23 23 23" -> "#171717" */
export function rgbToHex(rgbString: string): string {
  const parts = rgbString.trim().split(/\s+/);
  if (parts.length !== 3) return '#000000';
  const toHex = (s: string): string => {
    const n = parseInt(s, 10);
    return (Number.isNaN(n) ? 0 : Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
  };
  return `#${parts.map(toHex).join('')}`;
}

function buildPalette(mode: 'light' | 'dark'): GluestackColors {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(colors[mode])) {
    result[toCamelCase(key)] = rgbToHex(value);
  }
  return result as GluestackColors;
}

// Computed once per mode: the palette is static.
const palettes = { light: buildPalette('light'), dark: buildPalette('dark') };

/** Hex palette for the given mode (for non-hook callers and tests). */
export function getPalette(mode: 'light' | 'dark'): GluestackColors {
  return palettes[mode];
}

/**
 * Theme-aware hex colors for props that can't take a className
 * (Ionicons `color`, ActivityIndicator, placeholderTextColor, navigation).
 *   const colors = useGluestackColors(); colors.mutedForeground -> '#5b6660'
 */
export function useGluestackColors(): GluestackColors {
  const { colorScheme } = useColorScheme();
  return palettes[colorScheme === 'dark' ? 'dark' : 'light'];
}

/** Theme object for react-native-calendars. */
export function useCalendarTheme(): Record<string, string> {
  const palette = useGluestackColors();
  return {
    backgroundColor: palette.background,
    calendarBackground: palette.background,
    textSectionTitleColor: palette.mutedForeground,
    selectedDayBackgroundColor: palette.primary,
    selectedDayTextColor: palette.primaryForeground,
    todayTextColor: palette.primary,
    todayBackgroundColor: palette.accent,
    dayTextColor: palette.foreground,
    textDisabledColor: palette.subtleForeground,
    dotColor: palette.primary,
    selectedDotColor: palette.primaryForeground,
    arrowColor: palette.foreground,
    monthTextColor: palette.foreground,
    indicatorColor: palette.primary,
  };
}
