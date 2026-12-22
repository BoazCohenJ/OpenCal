import React from 'react';
import { Text } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../theme';
import type { EVENT_ICON_KEYS } from '../utils/eventIconKeys';
import { EVENT_ICONS, UI_ICONS } from './iconPaths';

export { EVENT_ICONS };

export type IconName = keyof typeof UI_ICONS;
export type EventIconKey = keyof typeof EVENT_ICONS;
type Same<A, B> = [A, B] extends [B, A] ? true : never;
/** Fails to compile unless the icons drawn here are exactly the ones events can carry. */
export const ICON_KEYS_MATCH: Same<EventIconKey, (typeof EVENT_ICON_KEYS)[number]> = true;

// Icons are decoration: what they mean is said by the label of the button or text they're in.
const DECORATIVE = { 'aria-hidden': true };

/** One icon. Memoized: screens draw dozens of them, and they hardly ever change. */
const Glyph = React.memo(function Glyph({ d, size, color, strokeWidth }: { d: string; size: number; color: string; strokeWidth: number }) {
  return (
    <Svg {...DECORATIVE} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d={d} />
    </Svg>
  );
});

export function Icon({
  name,
  size = 20,
  color,
  strokeWidth = 2,
}: {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  const { colors } = useTheme();
  return <Glyph d={UI_ICONS[name]} size={size} color={color ?? colors.text} strokeWidth={strokeWidth} />;
}

const ICON_PREFIX = 'icon:';

export const toIconValue = (key: EventIconKey): string => `${ICON_PREFIX}${key}`;

export function eventIconKey(value?: string): EventIconKey | null {
  if (!value?.startsWith(ICON_PREFIX)) return null;
  const key = value.slice(ICON_PREFIX.length);
  return key in EVENT_ICONS ? (key as EventIconKey) : null;
}

/**
 * Renders an event/stamp glyph: an SVG icon for `icon:<key>` values, or the raw text for
 * emoji values saved before icons existed. Renders nothing when unset.
 */
export function EventGlyph({
  value,
  size = 16,
  color,
  fallback,
}: {
  value?: string;
  size?: number;
  color?: string;
  fallback?: EventIconKey;
}) {
  const { colors } = useTheme();
  const key = eventIconKey(value) ?? (value ? null : fallback ?? null);
  if (key) {
    return <Glyph d={EVENT_ICONS[key]} size={size} color={color ?? colors.text} strokeWidth={2} />;
  }
  if (!value) return null;
  return <Text style={{ fontSize: size * 0.95, lineHeight: size * 1.2 }}>{value}</Text>;
}
