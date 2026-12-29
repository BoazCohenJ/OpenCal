import { addDays, format, isSameDay, isSameMonth, startOfDay } from 'date-fns';
import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, SectionList, Text, View } from 'react-native';
import { CappedText } from '../components/CappedText';
import { EventGlyph, eventIconKey, Icon } from '../components/Icon';
import { foldOf, inFoldOf, type FoldInfo } from '../services/fold';
import { occurrencesByDay, type Occurrence } from '../services/occurrences';
import { createStyles, fonts, radius, spacing } from '../theme';
import { deepText, readableOn, softBg } from '../utils/color';
import { dayKey, formatFullDay, formatMonthYear, formatTime, formatWeekdayFull } from '../utils/dates';
import { eventLabel } from '../utils/format';

const PAGE_DAYS = 60;
const MAX_DAYS = 730;

interface DayRow {
  day: Date;
  data: Occurrence[];
}

interface DaySection {
  key: string;
  day: Date;
  /** First section of a new month: shows a month divider above the day. */
  newMonth: boolean;
  data: Occurrence[];
}

/**
 * The days from `fromMs` that have something on them (plus today), worked out a page at a time and
 * kept, so loading more only works out the new page.
 */
function dayPages(getOccurrences: (from: Date, to: Date) => Occurrence[], fromMs: number): (page: number) => DayRow[] {
  const cache = new Map<number, DayRow[]>();
  return (page) => {
    const cached = cache.get(page);
    if (cached) return cached;
    const from = addDays(new Date(fromMs), page * PAGE_DAYS);
    const count = Math.min(PAGE_DAYS, MAX_DAYS - page * PAGE_DAYS);
    const byDay = occurrencesByDay(getOccurrences(from, addDays(from, count)), from, count);
    const today = startOfDay(new Date());
    const rows: DayRow[] = [];
    for (let i = 0; i < count; i++) {
      const day = addDays(from, i);
      const data = byDay[i]!.sort(
        (a, b) => Number(b.event.isAllDay) - Number(a.event.isAllDay) || a.start.getTime() - b.start.getTime(),
      );
      if (data.length || isSameDay(day, today)) rows.push({ day, data });
    }
    cache.set(page, rows);
    return rows;
  };
}

/** One event (or folded block). Memoized, so loading more days or editing one event leaves the other rows alone. */
const ScheduleRow = React.memo(function ScheduleRow({
  occ: o,
  past,
  live,
  onPressEvent,
  onToggleFold,
}: {
  occ: Occurrence;
  past: boolean;
  /** Happening now. */
  live: boolean;
  onPressEvent: (o: Occurrence) => void;
  onToggleFold: (fold: FoldInfo) => void;
}) {
  const styles = useStyles();
  const allDay = o.event.isAllDay;
  const fold = foldOf(o);
  if (fold) {
    const count = fold.members.length;
    const extra = fold.expanded ? 'Tap to fold' : fold.shown ? `${fold.shown} shown below` : 'Tap to show them';
    return (
      <Pressable
        onPress={() => onToggleFold(fold)}
        accessibilityRole="button"
        accessibilityLabel={`${o.event.title}, ${count} events. ${extra}`}
        style={({ pressed }) => [styles.item, past && styles.past, pressed && styles.pressed]}
      >
        <View style={styles.time}>
          <CappedText style={styles.timeMain} numberOfLines={1} maxFontSizeMultiplier={1.3}>{formatTime(o.start)}</CappedText>
          <CappedText style={styles.timeSub} numberOfLines={1} maxFontSizeMultiplier={1.3}>{formatTime(o.end)}</CappedText>
        </View>
        <View style={[styles.block, styles.foldBlock, { backgroundColor: softBg(o.color), borderColor: o.color }]}>
          <View style={styles.body}>
            <Text style={[styles.title, { color: deepText(o.color) }]} numberOfLines={1}>
              {o.event.title}
            </Text>
            <Text style={[styles.meta, { color: deepText(o.color) }]} numberOfLines={1}>
              {count} events · {extra}
            </Text>
          </View>
          <View style={styles.foldIcon}>
            <Icon name={fold.expanded ? 'chevron-up' : 'chevron-down'} size={18} color={deepText(o.color)} />
          </View>
        </View>
      </Pressable>
    );
  }
  // Solid for all day and for what is on right now, a tint for the rest, like the other views.
  const solid = allDay || live;
  const ink = solid ? readableOn(o.color) : deepText(o.color);
  return (
    <Pressable
      onPress={() => onPressEvent(o)}
      accessibilityRole="button"
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.item,
        inFoldOf(o) && styles.inFold,
        past && styles.past,
        (hovered || pressed) && styles.pressed,
      ]}
    >
      <View style={styles.time}>
        {allDay ? (
          <CappedText style={styles.timeSub} numberOfLines={1} maxFontSizeMultiplier={1.3}>All day</CappedText>
        ) : (
          <>
            <CappedText style={styles.timeMain} numberOfLines={1} maxFontSizeMultiplier={1.3}>{formatTime(o.start)}</CappedText>
            {o.end > o.start ? <CappedText style={styles.timeSub} numberOfLines={1} maxFontSizeMultiplier={1.3}>{formatTime(o.end)}</CappedText> : null}
          </>
        )}
      </View>
      <View style={[styles.block, allDay && styles.blockAllDay, { backgroundColor: solid ? o.color : softBg(o.color) }]}>
        {eventIconKey(o.event.emoji) ? <EventGlyph value={o.event.emoji} size={18} color={ink} /> : null}
        <View style={styles.body}>
          <Text style={[styles.title, { color: ink }]} numberOfLines={2}>
            {eventLabel(o.event)}
          </Text>
          {o.event.location ? (
            <Text style={[styles.meta, { color: ink }]} numberOfLines={1}>
              {o.event.location}
            </Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
});

/**
 * Agenda list: every day that has something on it, starting at `start`, loading further ahead as
 * you scroll. Today is always shown (even when empty) so you know where "now" is.
 */
export const ScheduleView = React.memo(function ScheduleView({
  start,
  getOccurrences,
  onPressEvent,
  onPressDay,
  onToggleFold,
}: {
  start: Date;
  getOccurrences: (from: Date, to: Date) => Occurrence[];
  onPressEvent: (o: Occurrence) => void;
  onPressDay: (d: Date) => void;
  /** Unfolds or folds a calendar's block (see services/fold). */
  onToggleFold: (fold: FoldInfo) => void;
}) {
  const styles = useStyles();
  const fromMs = startOfDay(start).getTime();
  const [days, setDays] = useState(PAGE_DAYS);
  // Restart the window whenever the start day changes (arrows / "Today").
  const [prevFrom, setPrevFrom] = useState(fromMs);
  if (prevFrom !== fromMs) {
    setPrevFrom(fromMs);
    setDays(PAGE_DAYS);
  }
  const listRef = useRef<SectionList<Occurrence, DaySection>>(null);
  useEffect(() => {
    listRef.current?.getScrollResponder()?.scrollTo({ y: 0, animated: false });
  }, [fromMs]);

  // A short list asks for more pages straight away; redoing every earlier day each time held up taps for seconds.
  const pageRows = useMemo(() => dayPages(getOccurrences, fromMs), [getOccurrences, fromMs]);

  const sections = useMemo<DaySection[]>(() => {
    const result: DaySection[] = [];
    let prev: Date | null = null;
    for (let page = 0; page * PAGE_DAYS < days; page++) {
      for (const { day, data } of pageRows(page)) {
        result.push({ key: dayKey(day), day, newMonth: !prev || !isSameMonth(prev, day), data });
        prev = day;
      }
    }
    return result;
  }, [pageRows, days]);

  // A transition, so a tap (like the View button) is handled between pages instead of after them all.
  const loadMore = useCallback(() => startTransition(() => setDays((d) => Math.min(d + PAGE_DAYS, MAX_DAYS))), []);
  const now = new Date();
  const keyExtractor = useCallback((o: Occurrence) => o.key, []);

  return (
    <SectionList
      ref={listRef}
      sections={sections}
      keyExtractor={keyExtractor}
      stickySectionHeadersEnabled={false}
      onEndReached={loadMore}
      onEndReachedThreshold={0.6}
      initialNumToRender={12}
      maxToRenderPerBatch={8}
      updateCellsBatchingPeriod={40}
      windowSize={7}
      removeClippedSubviews
      contentContainerStyle={styles.content}
      renderSectionHeader={({ section }) => {
        const isToday = isSameDay(section.day, now);
        return (
          <View>
            {section.newMonth && !isSameMonth(section.day, fromMs) ? <Text style={styles.month}>{formatMonthYear(section.day)}</Text> : null}
            <Pressable
              onPress={() => onPressDay(section.day)}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.dayHeader,
                hovered && styles.dayHeaderHover,
                pressed && styles.pressed,
              ]}
              accessibilityLabel={`Open ${formatFullDay(section.day)}`}
            >
              <Text style={styles.dayTitle}>{`${formatWeekdayFull(section.day)}${isSameMonth(section.day, fromMs) ? '' : `, ${format(section.day, 'MMM')}`} ${section.day.getDate()}`}</Text>
              {isToday ? (
                <View style={styles.today}>
                  <Text style={styles.todayText}>Today</Text>
                </View>
              ) : null}
              {section.data.length === 0 ? <Text style={styles.nothing}>Nothing planned</Text> : null}
            </Pressable>
          </View>
        );
      }}
      renderItem={({ item: o }) => (
        <ScheduleRow
          occ={o}
          past={o.end < now}
          live={!o.event.isAllDay && o.start <= now && o.end > now}
          onPressEvent={onPressEvent}
          onToggleFold={onToggleFold}
        />
      )}
    />
  );
});

const useStyles = createStyles((colors) => ({
  content: { paddingHorizontal: spacing.lg, paddingBottom: 32 },
  month: { fontFamily: fonts.display, fontSize: 25, color: colors.text, marginTop: 28 },
  dayHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingTop: 12, paddingBottom: 4, borderRadius: radius.sm },
  dayHeaderHover: { backgroundColor: colors.surfaceAlt },
  dayTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.text },
  today: { backgroundColor: colors.primary, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  todayText: { fontSize: 13, fontFamily: fonts.medium, color: colors.onPrimary },
  nothing: { fontSize: 14, color: colors.textMuted, marginLeft: 'auto' },
  item: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  past: { opacity: 0.7 },
  pressed: { opacity: 0.7 },
  // Wide enough for "12:30 PM" at the largest size it grows to.
  time: { width: 84, paddingTop: 10 },
  timeMain: { fontSize: 14, fontWeight: '500', color: colors.text, fontVariant: ['tabular-nums'] },
  timeSub: { fontSize: 13, color: colors.textMuted, marginTop: 1, fontVariant: ['tabular-nums'] },
  block: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 9 },
  blockAllDay: { minHeight: 38, paddingVertical: 7 },
  foldBlock: { borderWidth: 1.5 },
  foldIcon: { justifyContent: 'center' },
  // Events of an unfolded block, indented under it.
  inFold: { marginLeft: 20 },
  body: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '500' },
  meta: { fontSize: 14, fontFamily: fonts.regular, opacity: 0.85 },
}));
