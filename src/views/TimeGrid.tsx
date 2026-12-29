import React, { useEffect, useState } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import { CappedText } from '../components/CappedText';
import { COMPACT_MAX_SCALE } from '../components/SpanBar';
import { createStyles } from '../theme';
import { minutesSinceMidnight } from '../utils/dates';
import { HOUR_HEIGHT, PX_PER_MIN } from './layout';

export const GUTTER_WIDTH = 48;

/** How much the phone's text size enlarges text on the grid, whose blocks can't grow with it. */
export const gridTextScale = (): number => Math.min(PixelRatio.getFontScale(), COMPACT_MAX_SCALE);

/** How many lines of text fit in `room` px. At least one. */
export const linesIn = (room: number, lineHeight: number, max: number): number =>
  Math.min(max, Math.max(1, Math.floor(room / (lineHeight * gridTextScale()))));

/** Lets the calendar screen line up a neighbouring page's scroll with the one on screen. */
export interface TimeGridHandle {
  scrollToY: (y: number) => void;
  /** Ends selection mode like Done (staged moves are saved). Returns false when nothing was selected. */
  endSelection: () => boolean;
}
export const GRID_HEIGHT = HOUR_HEIGHT * 24;
const HOURS = Array.from({ length: 24 }, (_, h) => h);

const hourLabel = (h: number) => (h === 0 ? '' : h === 12 ? '12 PM' : h < 12 ? `${h} AM` : `${h - 12} PM`);

/**
 * For the columns' `onLayout`: takes the measured width unless it's what the column already has, give
 * or take rounding, or 0, which is what a page out of sight measures.
 */
export const measuredWidth = (measured: number) => (known: number): number =>
  measured <= 0 || Math.abs(measured - known) < 1 ? known : measured;

export const HourGutter = React.memo(function HourGutter() {
  const styles = useStyles();
  return (
    <View style={{ width: GUTTER_WIDTH, height: GRID_HEIGHT }}>
      {HOURS.map((h) => (
        <CappedText key={h} numberOfLines={1} maxFontSizeMultiplier={COMPACT_MAX_SCALE} style={[styles.hourLabel, { top: h * HOUR_HEIGHT - 7 }]}>
          {hourLabel(h)}
        </CappedText>
      ))}
    </View>
  );
});

export const HourLines = React.memo(function HourLines() {
  const styles = useStyles();
  return (
    <View style={[StyleSheet.absoluteFill, styles.noPointer]}>
      {HOURS.map((h) => (
        <View key={h} style={[styles.hourLine, { top: h * HOUR_HEIGHT }]} />
      ))}
    </View>
  );
});

/**
 * The current time. Drawn twice: `behind` the events at full strength, and over them as a faint line, so
 * it shows where the day is without striking through the title of what's happening now.
 */
export const NowLine = React.memo(function NowLine({ behind = false }: { behind?: boolean }) {
  const styles = useStyles();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);
  return (
    <View style={[styles.now, !behind && styles.nowOver, styles.noPointer, { top: minutesSinceMidnight(now) * PX_PER_MIN - 4 }]}>
      <View style={styles.nowDot} />
      <View style={[styles.nowLine, !behind && styles.nowLineOver]} />
    </View>
  );
});

const useStyles = createStyles((colors) => ({
  noPointer: { pointerEvents: 'none' },
  hourLabel: { position: 'absolute', right: 8, fontSize: 11, color: colors.textFaint, fontWeight: '400', fontVariant: ['tabular-nums'] },
  hourLine: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.hairline },
  now: { position: 'absolute', left: -4, right: 0, flexDirection: 'row', alignItems: 'center' },
  nowOver: { zIndex: 20 },
  nowDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.nowLine, borderWidth: 2, borderColor: colors.surface },
  nowLine: { flex: 1, height: 2, backgroundColor: colors.nowLine },
  nowLineOver: { opacity: 0.3 },
}));
