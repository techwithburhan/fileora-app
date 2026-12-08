import { useMemo } from 'react';
import { useColorScheme } from 'react-native';
import type { CategoryId } from './data/tools';
import { useStore } from './store/store';
import { useRemote } from './remote/remote';
import { readableOn, textOn, mix, contrast } from './festival/colour';

/** Fileora brand colours (same as the website). */
export const brand = {
  green: '#17AF64',
  greenDark: '#169D72',
  navy: '#04336B',
  blue: '#006DFC',
  blueDark: '#0054C8',
};

export type Theme = {
  dark: boolean;
  bg: string;
  surface: string;
  surface2: string;
  line: string;
  ink: string;
  ink2: string;
  muted: string;
  accent: string;
  onAccent: string;
  link: string;
  header: string;
  danger: string;
  /** green text/icons that pass contrast on this background */
  accentInk: string;
  /** maintenance / warning notes */
  warnBg: string;
  warnLine: string;
  warnInk: string;
  /** the app language when this theme was made (only so screens redraw when it changes) */
  lang?: string;
  /* app 1.4: glass design */
  /** solid card colour (where something must not show through, e.g. text over moving content) */
  card: string;
  /** thin light edge of glass cards */
  glassLine: string;
  /** soft shadow colour under glass cards */
  shadow: string;
  /** the page backdrop: base gradient (top, bottom) and two soft colour glows (solid hex: SVG stops ignore rgba) */
  backdrop: [string, string, string, string];
  /** how strong the two glows are (0–1) */
  glow: [number, number];
};

const light: Theme = {
  dark: false,
  bg: '#F2F6FC',
  // 1.4: see-through glass over the soft page backdrop
  surface: 'rgba(255,255,255,0.74)',
  surface2: 'rgba(226,235,247,0.72)',
  line: '#DCE4EE',
  ink: brand.navy,
  ink2: '#26466F',
  muted: '#4A6185',
  accent: brand.green,
  onAccent: '#03213F',
  link: '#0062E3',
  header: '#FFFFFF',
  danger: '#C42B31',
  accentInk: '#0F7F49',
  warnBg: '#FFF6E0',
  warnLine: '#F2D58A',
  warnInk: '#8A5A00',
  card: '#FFFFFF',
  glassLine: 'rgba(255,255,255,0.9)',
  shadow: '#0B2A55',
  backdrop: ['#F5F9FF', '#EAF1FA', '#006DFC', '#17AF64'],
  glow: [0.14, 0.11],
};

const dark: Theme = {
  dark: true,
  bg: '#061223',
  surface: 'rgba(22,44,76,0.62)',
  surface2: 'rgba(30,58,96,0.6)',
  line: '#1E3A5F',
  ink: '#EAF2FF',
  ink2: '#C7D6EC',
  muted: '#93A9C9',
  accent: '#3CC680',
  onAccent: '#03213F',
  link: '#6AA8FF',
  header: '#0A1A30',
  danger: '#FF8A8D',
  accentInk: '#3CC680',
  warnBg: '#3A2A0B',
  warnLine: '#7A5A12',
  warnInk: '#F5C451',
  card: '#0C1E36',
  glassLine: 'rgba(255,255,255,0.12)',
  shadow: '#000000',
  backdrop: ['#071628', '#050E1C', '#006DFC', '#3CC680'],
  glow: [0.22, 0.12],
};

/**
 * app 1.4: a glass card — see-through surface, a thin light edge and a soft shadow (no real blur:
 * that costs too much on mid-range Android phones; the soft backdrop gives the glass look instead).
 */
export function glass(theme: Theme, radius?: number, flat = false) {
  if (flat) {
    // long lists: no shadow (an iPhone draws a shadow under a see-through view off-screen, which slows scrolling)
    return { backgroundColor: theme.surface, borderColor: theme.glassLine, borderWidth: 1, ...(radius ? { borderRadius: radius } : null) } as const;
  }
  return {
    backgroundColor: theme.surface,
    borderColor: theme.glassLine,
    borderWidth: 1,
    ...(radius ? { borderRadius: radius } : null),
    shadowColor: theme.shadow,
    shadowOpacity: theme.dark ? 0.35 : 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 0, // Android draws elevation shadows grey and heavy on see-through views
  } as const;
}

/** Light or dark: the user's choice in Settings, otherwise the phone's setting. */
export function useTheme(): Theme {
  const system = useColorScheme();
  const pref = useStore(s => s.theme);
  const isDark = pref === 'system' ? system === 'dark' : pref === 'dark';
  const accentLight = useRemote(st => st.config?.festival?.accent ?? '');
  // plugin 2.24 sends the festival's own dark-theme accent; older plugins: worked out below
  const accentDark = useRemote(st => (st.config?.festival?.accent ? st.config.festival.accent_dark || st.config.festival.accent : ''));
  const accent = isDark ? accentDark : accentLight;
  const lang = useStore(s => s.lang); // a new theme object per language: every screen redraws in it
  const base = isDark ? dark : light;
  return useMemo(() => ({ ...(accent ? festivalTheme(base, accent) : base), lang }), [base, accent, lang]);
}

/**
 * App Center → Festival Themes: the festival's accent colour on buttons, the active tab and green
 * text, adjusted so text on it and the coloured text itself stay readable in light and dark mode.
 */
export function festivalTheme(base: Theme, colour: string): Theme {
  // in dark mode a deep festival colour is lightened until it stands out from the background
  let accent = colour;
  if (base.dark) {
    for (let t = 0; t <= 0.7 && contrast(accent, base.bg) < 3; t += 0.05) accent = mix(colour, '#FFFFFF', t);
  }
  return { ...base, accent, onAccent: textOn(accent), accentInk: readableOn(accent, base.bg) };
}

const CAT: Record<CategoryId, [string, string]> = {
  // [light, dark]
  pdf: [brand.blue, '#5CA0FF'],
  image: [brand.green, '#3CC680'],
  converter: ['#C96A00', '#F5A23A'],
  optimizer: ['#0E8F86', '#3CCFC4'],
  security: [brand.navy, '#8FB8FF'],
  editor: ['#6D3FD6', '#B497FF'],
  ai: ['#C2357A', '#FF8CC4'],
};

export function catColor(cat: CategoryId, theme: Theme): string {
  return CAT[cat][theme.dark ? 1 : 0];
}

/**
 * Chart colours per category (fixed order). Checked with the dataviz palette validator against
 * the light (#FFFFFF) and dark (#0C1E36) card colours: lightness band, chroma, colour-blind
 * separation of neighbours, normal-vision separation and 3:1 contrast all pass.
 */
const CHART: Record<CategoryId, [string, string]> = {
  pdf: ['#006DFC', '#3A86FF'],
  image: ['#129A57', '#1E9E5F'],
  converter: ['#C96A00', '#C8740F'],
  optimizer: ['#0E8F86', '#12A398'],
  security: ['#B23A48', '#E14F5B'],
  editor: ['#8A4DE0', '#9468F2'],
  ai: ['#C2357A', '#DD5A9B'],
};

export function chartColor(cat: CategoryId, theme: Theme): string {
  return CHART[cat][theme.dark ? 1 : 0];
}
