import { addDays, isSameMonth, startOfMonth, startOfWeek } from 'date-fns';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CappedText } from '../components/CappedText';
import { EventPill } from '../components/EventPill';
import { COMPACT_LANE_HEIGHT, COMPACT_MAX_SCALE, DESKTOP_LANE_HEIGHT, SpanBar } from '../components/SpanBar';
import { getSetting, setSetting } from '../services/database';
import { occurrencesByDay, sameOccurrences, type Occurrence } from '../services/occurrences';
import { MONTH_ROW_HEIGHT_KEY } from '../services/settingKeys';
import { createStyles, fonts } from '../theme';
import { dayKey, formatFullDay, formatWeekdayShort, WEEK_STARTS_ON } from '../utils/dates';
import { useDesktop } from '../utils/desktop';
import { isAllDayLike, layoutSpans } from './layout';

// Vertical space above the first pill in a cell (padding, day number, margin), and the height of one pill row.
const CELL_HEAD = 28;
const CELL_HEAD_DESKTOP = 31;
const DEFAULT_CAPACITY = 3;
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;
// Every month page has the same row height. New pages start from the last one measured (kept on the
// device, so this holds from launch), so they render once with the right number of pill rows
// instead of again after their first layout.
let knownRowHeight: number | null = null;
const rememberedRowHeight = (): number => (knownRowHeight ??= getSetting<number>(MONTH_ROW_HEIGHT_KEY, 0));
function rememberRowHeight(height: number): void {
  if (Math.round(height) !== Math.round(rememberedRowHeight())) setSetting(MONTH_ROW_HEIGHT_KEY, height);
  knownRowHeight = height;
}

interface MonthDay {
  date: Date;
  key: string;
  dayNum: string;
  weekend: boolean;
  inMonth: boolean;
  a11yDate: string;
}

interface DayCellProps {
  day: MonthDay;
  isToday: boolean;
  desktop: boolean;
  /** Every timed event of the day, and how many of them fit. */
  list: Occurrence[];
  shown: number;
  more: number;
  /** Room left for the bars that run across this day. */
  barsHeight: number;
  onPressDay: (d: Date) => void;
}

/** One day. Memoized on what it shows, so an edit redraws the days it touches rather than all 42. */
const DayCell = React.memo(
  function DayCell({ day: d, isToday, desktop, list, shown, more, barsHeight, onPressDay }: DayCellProps) {
    const styles = useStyles();
    return (
      <Pressable
        onPress={() => onPressDay(d.date)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.cell, d.weekend && styles.cellWeekend, hovered && styles.cellHover, pressed && styles.cellPressed]}
        accessibilityLabel={`${d.a11yDate}, ${list.length} ${list.length === 1 ? 'event' : 'events'}`}
      >
        {/* A new view when today moves here: Android can draw a background added later with square corners. */}
        <View key={isToday ? 'today' : 'day'} style={[styles.dayBadge, desktop && styles.dayBadgeDesktop, isToday && styles.dayBadgeToday]}>
          <CappedText
            maxFontSizeMultiplier={COMPACT_MAX_SCALE}
            style={[styles.dayText, desktop && styles.dayTextDesktop, !d.inMonth && styles.dayTextOutside, isToday && styles.dayTextToday]}
          >
            {d.dayNum}
          </CappedText>
        </View>
        {/* Events here are only a preview: a tap anywhere in the cell opens the day. */}
        <View style={[styles.events, { marginTop: barsHeight }]} pointerEvents="none">
          {list.slice(0, shown).map((o, i) => (
            <EventPill key={i} occ={o} variant="soft" compact />
          ))}
          {more > 0 ? (
            <CappedText numberOfLines={1} maxFontSizeMultiplier={COMPACT_MAX_SCALE} style={[styles.more, desktop && { fontSize: 11, lineHeight: 19 }]}>
              +{more}{desktop ? ' more' : ''}
            </CappedText>
          ) : null}
        </View>
      </Pressable>
    );
  },
  (a, b) =>
    a.day === b.day &&
    a.isToday === b.isToday &&
    a.desktop === b.desktop &&
    a.shown === b.shown &&
    a.more === b.more &&
    a.barsHeight === b.barsHeight &&
    a.onPressDay === b.onPressDay &&
    sameOccurrences(a.list, b.list),
);

const NO_EVENTS: Occurrence[] = [];

/** Memoized: the pages beside the current one keep their props while swiping, so they skip rendering. */
export const MonthView = React.memo(function MonthView({
  today,
  month,
  occurrences,
  onPressDay,
}: {
  /** Today's day key, so a page kept past midnight moves its marker. */
  today: string;
  month: Date;
  occurrences: Occurrence[];
  onPressDay: (d: Date) => void;
}) {
  const styles = useStyles();
  const desktop = useDesktop();
  const LANE = desktop ? DESKTOP_LANE_HEIGHT : COMPACT_LANE_HEIGHT;
  // As many pill rows as the cells are tall: the week rows share the height, so measure one.
  const [rowHeight, setRowHeight] = useState(rememberedRowHeight);
  const capacityFor = (height: number) =>
    height > 0 ? Math.max(1, Math.floor((height - (desktop ? CELL_HEAD_DESKTOP : CELL_HEAD)) / LANE)) : DEFAULT_CAPACITY;
  const capacity = capacityFor(rowHeight);
  // Only the number of pill rows matters, so a measured height that fits as many rows renders nothing.
  const measured = (height: number) => {
    // A page out of sight is laid out with no height.
    if (height <= 0) return;
    rememberRowHeight(height);
    setRowHeight((prev) => (prev > 0 && capacityFor(prev) === capacityFor(height) ? prev : height));
  };
  const days = useMemo<MonthDay[]>(() => {
    const start = startOfWeek(startOfMonth(month), { weekStartsOn: WEEK_STARTS_ON });
    return Array.from({ length: 42 }, (_, i) => {
      const date = addDays(start, i);
      return {
        date,
        key: dayKey(date),
        dayNum: String(date.getDate()),
        weekend: isWeekend(date),
        inMonth: isSameMonth(date, month),
        a11yDate: formatFullDay(date),
      };
    });
  }, [month]);

  const { byDay, spanOccs } = useMemo(() => {
    const spans: Occurrence[] = [];
    const timed: Occurrence[] = [];
    for (let i = 0; i < occurrences.length; i++) {
      const o = occurrences[i]!;
      if (isAllDayLike(o)) spans.push(o);
      else timed.push(o);
    }
    const map = new Map<string, Occurrence[]>();
    const lists = occurrencesByDay(timed, days[0]!.date, days.length);
    for (let i = 0; i < days.length; i++) {
      const list = lists[i]!;
      if (list.length > 1) list.sort((a, b) => a.start.getTime() - b.start.getTime());
      map.set(days[i]!.key, list);
    }
    return { byDay: map, spanOccs: spans };
  }, [days, occurrences]);

  // Each week: its all-day and multi-day events as bars across their days (as many rows as fit, less
  // one when a day needs its "+N more" line), with the day cells leaving room underneath for the rest.
  const weeks = useMemo(
    () =>
      [0, 1, 2, 3, 4, 5].map((w) => {
        const week = days.slice(w * 7, w * 7 + 7);
        const { segments, lanes } = layoutSpans(spanOccs, week[0]!.date);
        let shownLanes = Math.min(lanes, capacity);
        // Bars filling every row would leave no room for a day's "+N more" line, so give up the last one.
        if (shownLanes === capacity) {
          const crowded = week.some(
            (d, col) =>
              (byDay.get(d.key)?.length ?? 0) > 0 ||
              segments.some((s) => s.lane >= shownLanes && col >= s.col && col < s.col + s.length),
          );
          if (crowded) shownLanes--;
        }
        return { week, segments: segments.filter((s) => s.lane < shownLanes), hidden: segments.filter((s) => s.lane >= shownLanes) };
      }),
    [days, spanOccs, capacity, byDay],
  );

  return (
    <View style={styles.container}>
      <View style={styles.weekdays}>
        {days.slice(0, 7).map((d) => {
          const short = formatWeekdayShort(d.date);
          return (
            <Text key={d.date.getDay()} style={[styles.weekday, d.weekend && styles.weekdayWeekend]}>
              {desktop ? short : short[0]}
            </Text>
          );
        })}
      </View>
      {weeks.map(({ week, segments, hidden }, wi) => (
        <View key={wi} style={styles.week} onLayout={wi === 0 ? (e) => measured(e.nativeEvent.layout.height) : undefined}>
          {week.map((d, col) => {
            const list = byDay.get(d.key) ?? NO_EVENTS;
            // Only the bars over this day take room from its events, not those elsewhere in the week.
            const lanes = segments.reduce((most, s) => (col >= s.col && col < s.col + s.length ? Math.max(most, s.lane + 1) : most), 0);
            const room = capacity - lanes;
            const hiddenHere = hidden.filter((h) => col >= h.col && col < h.col + h.length).length;
            // When something doesn't fit, the last row becomes the "+N more" line. Hidden bars can only be counted.
            const overflow = hiddenHere > 0 || list.length > room;
            const shown = overflow ? Math.max(0, room - 1) : list.length;
            const more = overflow ? list.length - shown + hiddenHere : 0;
            return (
              <DayCell
                // By place, not date: a page that moves to another month fills in the same cells.
                key={col}
                day={d}
                isToday={d.key === today}
                desktop={desktop}
                list={list}
                shown={shown}
                more={more}
                barsHeight={lanes * LANE}
                onPressDay={onPressDay}
              />
            );
          })}
          <View style={[styles.spans, desktop && { top: CELL_HEAD_DESKTOP }]} pointerEvents="none">
            {segments.map((seg, i) => (
              <SpanBar
                key={i}
                occ={seg.occ}
                compact
                fromPrev={seg.fromPrev}
                toNext={seg.toNext}
                style={{ position: 'absolute', top: seg.lane * LANE, left: `${(seg.col / 7) * 100}%`, width: `${(seg.length / 7) * 100}%` }}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
});

const useStyles = createStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  weekdays: { flexDirection: 'row', paddingTop: 4, paddingBottom: 8 },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '500', color: colors.textMuted },
  weekdayWeekend: { color: colors.textFaint },
  week: { flex: 1, flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  cell: { flex: 1, paddingHorizontal: 2, paddingTop: 2, overflow: 'hidden' },
  cellWeekend: { backgroundColor: colors.weekend },
  cellPressed: { backgroundColor: colors.surfaceAlt },
  cellHover: { backgroundColor: colors.surfaceAlt },
  // minWidth, not width: two digits in a large system font are wider than the circle.
  dayBadge: { alignSelf: 'center', minWidth: 24, height: 24, paddingHorizontal: 2, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  dayBadgeDesktop: { alignSelf: 'flex-start', minWidth: 24, height: 24, marginLeft: 4, marginTop: 2, marginBottom: 2 },
  dayTextDesktop: { fontSize: 13 },
  dayBadgeToday: { backgroundColor: colors.primary },
  dayText: { fontSize: 13, fontFamily: fonts.medium, color: colors.text },
  dayTextOutside: { color: colors.textFaint, opacity: 0.6 },
  dayTextToday: { color: colors.onPrimary },
  events: { gap: 2 },
  // Below the day number (2 padding + 24 badge + 1 margin, and a little air).
  spans: { position: 'absolute', top: 28, left: 1, right: 1 },
  more: { fontSize: 10, lineHeight: 16, color: colors.textMuted, fontWeight: '500', paddingLeft: 3 },
}));
