import { colors } from '../../components/ui/gluestack-ui-provider/config';
import {
  getPalette,
  rgbToHex,
  toCamelCase,
  type GluestackColors,
} from '../../components/ui/gluestack-ui-provider/useGluestackColors';
import { buildNavigationTheme } from './colors';

const MODES = ['light', 'dark'] as const;

/** WCAG 2.x relative luminance of a #rrggbb color. */
function luminance(hex: string): number {
  const channel = (i: number): number => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('palette', () => {
  it('defines the same variables in light and dark', () => {
    expect(Object.keys(colors.dark).sort()).toEqual(Object.keys(colors.light).sort());
  });

  it.each(MODES)('has a valid RGB triplet for every %s variable', (mode) => {
    for (const value of Object.values(colors[mode])) {
      expect(value).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
      expect(value.split(' ').every((n) => Number(n) <= 255)).toBe(true);
    }
  });

  // Text/background pairs the screens actually use; body text needs AA (4.5:1).
  const PAIRS: [keyof GluestackColors, keyof GluestackColors][] = [
    ['foreground', 'background'],
    ['foreground', 'card'],
    ['mutedForeground', 'background'],
    ['mutedForeground', 'card'],
    ['primary', 'card'],
    ['primaryForeground', 'primary'],
    ['primarySoftForeground', 'primarySoft'],
    ['secondaryForeground', 'secondary'],
    ['destructive', 'card'],
    ['destructive', 'destructiveSoft'],
    ['mutedForeground', 'secondary'],
    ['warningForeground', 'warningSoft'],
  ];

  it.each(MODES)('meets WCAG AA for text pairs in %s mode', (mode) => {
    const p = getPalette(mode);
    for (const [fg, bg] of PAIRS) {
      expect({ pair: `${fg} on ${bg}`, ok: contrast(p[fg], p[bg]) >= 4.5 }).toEqual({
        pair: `${fg} on ${bg}`,
        ok: true,
      });
    }
  });

  // subtle-foreground labels sit on both cards and the screen ground
  // (grocery category headers, Settings section titles).
  it.each(MODES)('keeps subtle text at 3:1 on card and background in %s mode', (mode) => {
    const p = getPalette(mode);
    expect(contrast(p.subtleForeground, p.card)).toBeGreaterThanOrEqual(3);
    expect(contrast(p.subtleForeground, p.background)).toBeGreaterThanOrEqual(3);
  });
});

describe('color helpers', () => {
  it('camel-cases CSS variable names, including digit segments', () => {
    expect(toCamelCase('--primary-soft-foreground')).toBe('primarySoftForeground');
    expect(toCamelCase('--chart-1')).toBe('chart1');
  });

  it('converts RGB triplets to hex', () => {
    expect(rgbToHex('31 122 77')).toBe('#1f7a4d');
    expect(rgbToHex('0 0 300')).toBe('#0000ff');
  });

  it('falls back to black for the wrong number of channels or non-numbers', () => {
    expect(rgbToHex('1 2')).toBe('#000000');
    expect(rgbToHex('not a color')).toBe('#000000');
  });
});

describe('buildNavigationTheme', () => {
  it.each(MODES)('maps the %s palette onto navigation colors', (mode) => {
    const p = getPalette(mode);
    const theme = buildNavigationTheme(mode);
    expect(theme.dark).toBe(mode === 'dark');
    expect(theme.colors).toMatchObject({
      primary: p.primary,
      background: p.background,
      card: p.card,
      text: p.foreground,
      border: p.border,
    });
  });
});
