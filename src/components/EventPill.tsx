import React from 'react';
import { Pressable, View } from 'react-native';
import { CappedText } from './CappedText';
import type { Occurrence } from '../services/occurrences';
import { createStyles } from '../theme';
import { deepText, readableOn, softBg } from '../utils/color';
import { eventLabel } from '../utils/format';
import { useDesktop } from '../utils/desktop';
import { COMPACT_BAR_HEIGHT, COMPACT_MAX_SCALE, DESKTOP_BAR_HEIGHT } from './SpanBar';
import { EventGlyph, eventIconKey } from './Icon';

export const EventPill = React.memo(function EventPill({
  occ,
  onPress,
  variant = 'solid',
  compact = false,
  suffix,
}: {
  occ: Occurrence;
  onPress?: () => void;
  variant?: 'soft' | 'solid' | 'dot';
  compact?: boolean;
  /** Small text after the title, e.g. 2/3 for day two of a three-day event. */
  suffix?: string;
}) {
  const styles = useStyles();
  const big = useDesktop() && compact;
  const label = eventLabel(occ.event);
  const hasIcon = eventIconKey(occ.event.emoji) !== null;
  if (variant === 'dot') {
    return (
      <Pressable onPress={onPress} hitSlop={2} style={styles.dotRow}>
        <View style={[styles.dot, { backgroundColor: occ.color }]} />
        {hasIcon && !compact ? <EventGlyph value={occ.event.emoji} size={12} color={occ.color} /> : null}
        <CappedText numberOfLines={1} maxFontSizeMultiplier={compact ? COMPACT_MAX_SCALE : undefined} style={[styles.dotText, compact && styles.compactText]}>
          {label}
        </CappedText>
      </Pressable>
    );
  }
  // Timed events are tinted and all-day ones solid, the same as on the Day and Week grids.
  const soft = variant === 'soft';
  const fg = soft ? deepText(occ.color) : readableOn(occ.color);
  const style = [
    styles.pill,
    compact && styles.pillCompact,
    big && styles.pillBig,
    { backgroundColor: soft ? softBg(occ.color) : occ.color },
  ];
  const content = (
    <>
      {hasIcon ? <EventGlyph value={occ.event.emoji} size={big ? 12 : compact ? 9 : 14} color={fg} /> : null}
      <CappedText
        numberOfLines={1}
        maxFontSizeMultiplier={compact ? COMPACT_MAX_SCALE : undefined}
        style={[styles.pillText, compact && styles.compactText, big && styles.textBig, { color: fg }]}
      >
        {label}
      </CappedText>
      {suffix ? (
        <CappedText maxFontSizeMultiplier={compact ? COMPACT_MAX_SCALE : undefined} style={[styles.suffix, compact && styles.compactText, { color: fg }]}>
          {suffix}
        </CappedText>
      ) : null}
    </>
  );
  // The month grid shows pills as a preview only; a View is much cheaper to mount than a Pressable.
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Pressable onPress={onPress} hitSlop={2} style={style}>
      {content}
    </Pressable>
  );
});

const useStyles = createStyles((colors) => ({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  pillCompact: { gap: 3, paddingHorizontal: 4, paddingVertical: 0, height: COMPACT_BAR_HEIGHT, borderRadius: 4 },
  pillText: { flex: 1, fontSize: 14, fontWeight: '600' },
  suffix: { fontSize: 12, fontWeight: '700' },
  pillBig: { height: DESKTOP_BAR_HEIGHT, paddingHorizontal: 6, gap: 4, borderRadius: 5 },
  textBig: { fontSize: 12, lineHeight: 15 },
  compactText: { fontSize: 10, lineHeight: 13, includeFontPadding: false, fontWeight: '500' },
  dotRow: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 1 },
  dot: { width: 3, height: 10, borderRadius: 2 },
  dotText: { flex: 1, fontSize: 12, color: colors.text },
}));
