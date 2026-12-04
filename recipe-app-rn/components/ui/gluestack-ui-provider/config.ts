import { vars } from 'nativewind';

// THE app palette ("Fresh Market"): the single source of truth for color.
// Values are space-separated RGB so Tailwind can apply alpha
// (`bg-primary/40`). Classes reach them via tailwind.config.js
// (`bg-card`, `text-muted-foreground`, …); raw color props (Ionicons,
// ActivityIndicator, placeholderTextColor) via `useThemeColors()`.
// Every key must exist in BOTH modes — the typed hook relies on it.
//
// Roles:
//   foreground          primary text            muted-foreground  secondary text
//   subtle-foreground   placeholders, disabled, chevrons, hint icons
//   background          screen ground           card              cards, sheets, inputs
//   primary             brand green: actions, links, active tab, primary buttons
//   primary-soft        tinted fills (badges, selected rows, step numbers)
//   secondary           chips / neutral fills   border(-subtle)   dividers
//   destructive(-soft)  delete, errors          warning(-soft/-foreground)  favorites, banners
export const colors = {
  light: {
    '--primary': '31 122 77',
    '--primary-foreground': '255 255 255',
    '--primary-soft': '228 242 234',
    '--primary-soft-foreground': '23 96 60',
    '--card': '255 255 255',
    '--card-foreground': '17 26 20',
    '--secondary': '238 242 239',
    '--secondary-foreground': '17 26 20',
    '--background': '245 247 245',
    '--popover': '255 255 255',
    '--popover-foreground': '17 26 20',
    '--muted': '238 242 239',
    '--muted-foreground': '91 102 96',
    '--subtle-foreground': '120 130 124',
    '--destructive': '198 40 40',
    '--destructive-soft': '253 236 236',
    '--success': '31 122 77',
    '--warning': '217 154 0',
    '--warning-soft': '255 244 214',
    '--warning-foreground': '133 77 14',
    '--foreground': '17 26 20',
    '--border': '227 232 228',
    '--border-subtle': '238 242 239',
    '--input': '214 221 216',
    '--ring': '31 122 77',
    '--accent': '238 242 239',
    '--accent-foreground': '17 26 20',
  },
  dark: {
    '--primary': '76 195 138',
    '--primary-foreground': '6 33 15',
    '--primary-soft': '24 51 38',
    '--primary-soft-foreground': '126 220 173',
    '--card': '23 30 26',
    '--card-foreground': '238 243 239',
    '--secondary': '34 43 38',
    '--secondary-foreground': '238 243 239',
    '--background': '14 19 16',
    '--popover': '23 30 26',
    '--popover-foreground': '238 243 239',
    '--muted': '34 43 38',
    '--muted-foreground': '154 165 158',
    '--subtle-foreground': '106 117 110',
    '--destructive': '255 138 128',
    '--destructive-soft': '58 26 24',
    '--success': '76 195 138',
    '--warning': '242 193 78',
    '--warning-soft': '58 46 16',
    '--warning-foreground': '242 193 78',
    '--foreground': '238 243 239',
    '--border': '38 48 42',
    '--border-subtle': '30 38 33',
    '--input': '48 60 53',
    '--ring': '76 195 138',
    '--accent': '34 43 38',
    '--accent-foreground': '238 243 239',
  },
} satisfies Record<'light' | 'dark', Record<`--${string}`, string>>;

// Config for nativewind vars() - used by provider
export const config = {
  light: vars(colors.light),
  dark: vars(colors.dark),
};
