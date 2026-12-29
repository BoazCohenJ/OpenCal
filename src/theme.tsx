import React, { createContext, useContext, useMemo } from 'react';
import { StyleSheet, useColorScheme, type TextStyle } from 'react-native';
import { setEventColorScheme } from './utils/color';
import { NAMED_PALETTE } from './utils/palette';

// Signage palette: cool white and ink, with one signal yellow for "today" and the main action. Events
// bring their own colors, so nothing else on screen competes with them.
const light = {
  bg: '#F1F3F5',
  surface: '#FFFFFF',
  surfaceAlt: '#E7EAEE',
  border: '#D9DDE3',
  hairline: '#E8EBEF',
  text: '#101317',
  textMuted: '#59616D',
  textFaint: '#7E8793',
  /** Strong neutral used for selected segments and high-emphasis cards. */
  ink: '#101317',
  onInk: '#FFFFFF',
  onInkMuted: 'rgba(255, 255, 255, 0.7)',
  /** A fill, never a text color: yellow can't be read on white. Text and icons use `accentText`. */
  primary: '#FFC91F',
  primarySoft: '#FFF0BF',
  /** Text/icons drawn on `primary`. */
  onPrimary: '#101317',
  /** Links, active icons and focus borders. */
  accentText: '#101317',
  weekend: '#F8F9FB',
  todayTint: 'rgba(255, 201, 31, 0.10)',
  danger: '#C4261D',
  dangerSoft: '#FCE4E1',
  nowLine: '#E5372A',
  backdrop: 'rgba(16, 19, 23, 0.45)',
  shadow: '#101317',
};

export type Palette = typeof light;

const dark: Palette = {
  bg: '#0D0F12',
  surface: '#16191E',
  surfaceAlt: '#242930',
  border: '#323841',
  hairline: '#23282F',
  text: '#F1F3F6',
  textMuted: '#A0A8B4',
  textFaint: '#79828F',
  ink: '#F1F3F6',
  onInk: '#101317',
  onInkMuted: 'rgba(16, 19, 23, 0.7)',
  primary: '#FFCF33',
  primarySoft: '#3B3214',
  onPrimary: '#101317',
  accentText: '#FFD75A',
  weekend: '#13161A',
  todayTint: 'rgba(255, 207, 51, 0.07)',
  danger: '#FF7B70',
  dangerSoft: '#411D1B',
  nowLine: '#FF5B4D',
  backdrop: 'rgba(0, 0, 0, 0.6)',
  shadow: '#000000',
};

export const palettes = { light, dark };

export type ThemeMode = 'system' | 'light' | 'dark';
export type ColorScheme = 'light' | 'dark';

/** Rubik, one family per weight (loaded in App.tsx). It draws Hebrew and Latin letters alike. */
export const fonts = {
  regular: 'Rubik_400Regular',
  medium: 'Rubik_500Medium',
  display: 'Rubik_600SemiBold',
  displayBold: 'Rubik_700Bold',
};

const familyForWeight = (weight: unknown): string => {
  const w = weight === 'bold' ? 700 : weight === 'normal' ? 400 : Number(weight);
  return w >= 700 ? fonts.displayBold : w >= 600 ? fonts.display : w >= 500 ? fonts.medium : fonts.regular;
};

/**
 * Gives text styles their Rubik file. Each weight is its own family, so `fontWeight` picks the family
 * and is dropped (Android would thicken it again). A style with only a size leaves the family alone:
 * those adjust another style.
 */
function withFont(style: TextStyle): TextStyle {
  if (style.fontFamily) return style;
  if (style.fontWeight !== undefined) {
    const { fontWeight, ...rest } = style;
    return { ...rest, fontFamily: familyForWeight(fontWeight) };
  }
  return style.fontSize !== undefined && style.color !== undefined ? { ...style, fontFamily: fonts.regular } : style;
}

export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 };
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };

export const shadow = {
  shadowColor: '#101317',
  shadowOpacity: 0.14,
  shadowRadius: 16,
  shadowOffset: { width: 0, height: 6 },
  elevation: 4,
};

/** Built-in swatches with display names (shown in the color picker). */
export { NAMED_PALETTE };

export const PALETTE = NAMED_PALETTE.map((c) => c.hex);

interface ThemeValue {
  colors: Palette;
  scheme: ColorScheme;
  mode: ThemeMode;
}

const ThemeContext = createContext<ThemeValue>({ colors: light, scheme: 'light', mode: 'system' });

export function ThemeProvider({ mode, children }: { mode: ThemeMode; children: React.ReactNode }) {
  const system = useColorScheme();
  const scheme: ColorScheme = mode === 'system' ? (system === 'dark' ? 'dark' : 'light') : mode;
  // Event tints are computed by plain helpers (softBg/deepText); point them at the active background
  // before any child renders.
  setEventColorScheme(scheme);
  const value = useMemo(() => ({ colors: palettes[scheme], scheme, mode }), [scheme, mode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = (): ThemeValue => useContext(ThemeContext);

/**
 * Themed StyleSheet factory. Call at module level, then use the returned hook inside components:
 *   const useStyles = createStyles((colors) => ({ box: { backgroundColor: colors.surface } }));
 *   const styles = useStyles();
 * Sheets are built once per palette and cached.
 */
export function createStyles<T extends StyleSheet.NamedStyles<T>>(factory: (colors: Palette) => T): () => T {
  const cache = new Map<Palette, T>();
  return function useStyles() {
    const { colors } = useContext(ThemeContext);
    let styles = cache.get(colors);
    if (!styles) {
      const sheet = factory(colors) as Record<string, TextStyle>;
      styles = StyleSheet.create(Object.fromEntries(Object.entries(sheet).map(([name, style]) => [name, withFont(style)]))) as unknown as T;
      cache.set(colors, styles);
    }
    return styles;
  };
}
