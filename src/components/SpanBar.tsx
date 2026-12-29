import React from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import { CappedText } from './CappedText';
import type { Occurrence } from '../services/occurrences';
import { createStyles } from '../theme';
import { readableOn } from '../utils/color';
import { eventLabel } from '../utils/format';
import { useDesktop } from '../utils/desktop';
import { EventGlyph, eventIconKey } from './Icon';

export const SPAN_BAR_HEIGHT = 17;
export const SPAN_LANE_HEIGHT = SPAN_BAR_HEIGHT + 2;
/** The small size the month grid uses to fit more rows into a cell. */
export const COMPACT_BAR_HEIGHT = 16;
export const COMPACT_LANE_HEIGHT = COMPACT_BAR_HEIGHT + 2;
/** Compact bars and pills have a fixed height, so their text follows a large system font only this far. */
export const COMPACT_MAX_SCALE = 1.15;
/** The month grid's bars on a desktop browser, where there is room for readable text. */
export const DESKTOP_BAR_HEIGHT = 19;
export const DESKTOP_LANE_HEIGHT = DESKTOP_BAR_HEIGHT + 1;

interface SpanBarProps {
  occ: Occurrence;
  fromPrev: boolean;
  toNext: boolean;
  onPress?: () => void;
  compact?: boolean;
  /** Where the bar goes. */
  style?: ViewStyle;
}

/** One long bar for an all-day or multi-day event; a square end means it carries on past that side. */
export const SpanBar = React.memo(function SpanBar({
  occ,
  fromPrev,
  toNext,
  onPress,
  compact = false,
  style,
}: SpanBarProps) {
  const styles = useStyles();
  const big = useDesktop() && compact;
  const fg = readableOn(occ.color);
  const shape = {
    borderTopLeftRadius: fromPrev ? 0 : 5,
    borderBottomLeftRadius: fromPrev ? 0 : 5,
    borderTopRightRadius: toNext ? 0 : 5,
    borderBottomRightRadius: toNext ? 0 : 5,
  };
  const content = (
    <>
      {eventIconKey(occ.event.emoji) ? <EventGlyph value={occ.event.emoji} size={big ? 12 : compact ? 9 : 10} color={fg} /> : null}
      <CappedText
        numberOfLines={1}
        maxFontSizeMultiplier={COMPACT_MAX_SCALE}
        style={[styles.text, compact && styles.textCompact, big && styles.textBig, { color: fg }]}
      >
        {eventLabel(occ.event)}
      </CappedText>
    </>
  );
  const box = [styles.bar, compact && styles.barCompact, big && styles.barBig, { backgroundColor: occ.color }, shape, style];
  if (!onPress) return <View style={box}>{content}</View>;
  return (
    <Pressable onPress={onPress} style={box}>
      {content}
    </Pressable>
  );
}, sameBar);

/** `style` is a new object on every render of a view, so compare what it says. */
function sameBar(a: SpanBarProps, b: SpanBarProps): boolean {
  if (a.occ !== b.occ || a.fromPrev !== b.fromPrev || a.toNext !== b.toNext || a.onPress !== b.onPress || a.compact !== b.compact) return false;
  if (a.style === b.style) return true;
  if (!a.style || !b.style) return false;
  const keys = Object.keys(a.style) as (keyof ViewStyle)[];
  return keys.length === Object.keys(b.style).length && keys.every((k) => a.style![k] === b.style![k]);
}

const useStyles = createStyles(() => ({
  bar: { height: SPAN_BAR_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 4, overflow: 'hidden' },
  barCompact: { height: COMPACT_BAR_HEIGHT, paddingHorizontal: 3, gap: 2 },
  text: { flex: 1, fontSize: 11, lineHeight: 14, includeFontPadding: false, fontWeight: '500' },
  textCompact: { fontSize: 10, lineHeight: 13 },
  barBig: { height: DESKTOP_BAR_HEIGHT, paddingHorizontal: 6, gap: 4 },
  textBig: { fontSize: 12, lineHeight: 15 },
}));
