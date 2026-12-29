import { addDays, isSameDay } from 'date-fns';
import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { COMPACT_MAX_SCALE, SpanBar, SPAN_LANE_HEIGHT } from '../components/SpanBar';
import { EventGlyph, eventIconKey } from '../components/Icon';
import { foldOf, isFoldBlock, type FoldInfo } from '../services/fold';
import { occurrencesByDay, type Occurrence } from '../services/occurrences';
import { createStyles, fonts } from '../theme';
import { deepText, softBg } from '../utils/color';
import { atMinutes, dayKey, formatFullDay, formatWeekdayShort, minutesSinceMidnight } from '../utils/dates';
import { eventLabel } from '../utils/format';
import { DraftBlock, type DraftProps } from './draft';
import { FoldBlock } from './FoldBlock';
import { layoutSpans, layoutTimed, placeX, PX_PER_MIN, slotMinutesFromPress } from './layout';
import { SelectableBlock, SelectionCheckbox, SelectionToolbar, TOOLBAR_CLEARANCE, useBlockHandlers, useEventSelection, type BlockProps, type PendingMove, type SelectedOccurrence } from './selection';
import { GRID_HEIGHT, GUTTER_WIDTH, HourGutter, HourLines, measuredWidth, NowLine, type TimeGridHandle } from './TimeGrid';

const MAX_SPAN_LANES = 4;
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

/** One event in a day column. Memoized, so an edit or a swipe draws only the blocks that changed. */
const WeekBlock = React.memo(function WeekBlock({ occ, top, height, left, width, selected, selectionMode, handlers, offset }: BlockProps) {
  const styles = useStyles();
  const fg = deepText(occ.color);
  const tall = height > 40;
  return (
    <SelectableBlock
      style={[styles.block, { top, height: height - 1, left, width, backgroundColor: softBg(occ.color) }]}
      selectedStyle={[styles.blockSelected, { borderColor: occ.color }]}
      selected={selected}
      selectionMode={selectionMode}
      drag={handlers.drag}
      offset={offset}
      onOpen={() => handlers.open(occ)}
      onToggle={() => handlers.toggle(occ)}
      onLongPress={() => handlers.select(occ)}
      accessibilityLabel={occ.event.title}
    >
      {selectionMode ? (
        <View style={styles.checkboxCorner}>
          <SelectionCheckbox color={occ.color} checked={selected} size={13} />
        </View>
      ) : null}
      {tall && eventIconKey(occ.event.emoji) ? <EventGlyph value={occ.event.emoji} size={11} color={fg} /> : null}
      <Text numberOfLines={tall ? 3 : 1} maxFontSizeMultiplier={COMPACT_MAX_SCALE} style={[styles.blockText, { color: fg }]}>
        {eventLabel(occ.event)}
      </Text>
    </SelectableBlock>
  );
});

export const WeekView = React.memo(function WeekView({
  today,
  pageWidth,
  weekStart,
  occurrences,
  onPressEvent,
  onPressSlot,
  onPressDay,
  onToggleFold,
  onCommitMoves,
  onDeleteEvents,
  onSelectionModeChange,
  draft,
  active = true,
  onScrollY,
  ref,
}: {
  /** Today's day key, so a page kept past midnight moves its marker. */
  today: string;
  /** Width of the page, 0 until it's known. */
  pageWidth: number;
  weekStart: Date;
  occurrences: Occurrence[];
  onPressEvent: (o: Occurrence) => void;
  /** `point` is where the tap landed in the window. */
  onPressSlot: (start: Date, point: { x: number; y: number }) => void;
  /** The new-event pill, drawn when it falls in this week. */
  draft?: DraftProps | null;
  onPressDay: (d: Date) => void;
  /** Unfolds or folds a calendar's block (see services/fold). */
  onToggleFold: (fold: FoldInfo) => void;
  /** Saves moves staged in selection mode (on Done, or when leaving the page). */
  onCommitMoves: (moves: PendingMove[]) => void;
  onDeleteEvents: (picked: SelectedOccurrence[]) => void;
  onSelectionModeChange?: (active: boolean) => void;
  /** False for the neighbouring pages drawn beside the current one while swiping. */
  active?: boolean;
  onScrollY?: (y: number) => void;
  ref?: React.Ref<TimeGridHandle>;
}) {
  const styles = useStyles();
  // Known from the page's width before the first layout, so the events are there in the first frame.
  const [width, setWidth] = useState(() => Math.max(0, pageWidth - GUTTER_WIDTH));
  const scrollRef = useRef<ScrollView>(null);
  const colWidth = width / 7;
  // Checked events drag sideways a whole column (day) at a time.
  const {
    selected,
    selectionMode,
    hasPending,
    summary,
    select,
    toggle,
    move,
    done,
    cancel,
    selectedOccurrences,
    displayed,
    drag,
    offset,
    scrollEnabled,
  } = useEventSelection({ resetKey: `${dayKey(weekStart)}:${active}`, columnWidth: colWidth, occurrences, onCommitMoves, onSelectionModeChange });
  const handlers = useBlockHandlers({ open: onPressEvent, toggle, select, drag });
  const [draftDragging, setDraftDragging] = useState(false);

  const perDay = useMemo(
    () => {
      const lists = occurrencesByDay(displayed, weekStart, 7);
      return lists.map((occs, i) => {
        const day = addDays(weekStart, i);
        return { day, timed: layoutTimed(occs.filter((o) => !o.event.isAllDay), day, 17) };
      });
    },
    [weekStart, displayed],
  );
  // All-day and multi-day events run across the days they cover as one bar each.
  const spans = useMemo(() => layoutSpans(displayed, weekStart, 7, false), [displayed, weekStart]);
  const spanLanes = Math.min(spans.lanes, MAX_SPAN_LANES);
  const hiddenSpans = spans.segments.filter((s) => s.lane >= MAX_SPAN_LANES).length;
  const selectedHasRecurring = occurrences.some((o) => selected.includes(o.key) && o.event.recurrenceRule);

  useImperativeHandle(ref, () => ({
    scrollToY: (y) => scrollRef.current?.scrollTo({ y, animated: false }),
    endSelection: () => {
      if (!selectionMode) return false;
      done();
      return true;
    },
  }));

  useEffect(() => {
    const minutes = Math.max(0, minutesSinceMidnight(new Date()) - 120);
    const id = setTimeout(() => scrollRef.current?.scrollTo({ y: Math.min(minutes, 7 * 60) * PX_PER_MIN, animated: false }), 50);
    return () => clearTimeout(id);
  }, [weekStart]);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ width: GUTTER_WIDTH }} />
        {perDay.map(({ day }, col) => {
          const isToday = dayKey(day) === today;
          return (
            <Pressable
              key={col}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.dayHeader,
                hovered && styles.dayHeaderHover,
                pressed && styles.dayHeaderPressed,
              ]}
              onPress={() => onPressDay(day)}
              accessibilityLabel={`Open ${formatFullDay(day)}`}
            >
              <Text style={[styles.dow, isWeekend(day) && !isToday && styles.dowWeekend, isToday && styles.todayText]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{formatWeekdayShort(day)}</Text>
              {/* A new view when a reused page becomes this week: Android draws a background added later with square corners. */}
              <View key={isToday ? 'today' : 'day'} style={[styles.dateBadge, isToday && styles.dateBadgeToday]}>
                <Text style={[styles.dateText, isToday && styles.dateTextToday]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{day.getDate()}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {spans.segments.length > 0 ? (
        <View style={styles.allDayRow}>
          <View style={[styles.allDayGutter, { width: GUTTER_WIDTH }]}>
            <Text maxFontSizeMultiplier={COMPACT_MAX_SCALE} style={styles.allDayLabel}>All day</Text>
          </View>
          <View style={styles.allDayBars}>
            <View style={{ height: spanLanes * SPAN_LANE_HEIGHT }}>
              {spans.segments
                .filter((s) => s.lane < MAX_SPAN_LANES)
                .map((s) => (
                  <SpanBar
                    key={`${s.occ.key}@${s.col}`}
                    occ={s.occ}
                    fromPrev={s.fromPrev}
                    toNext={s.toNext}
                    onPress={() => onPressEvent(s.occ)}
                    style={{ position: 'absolute', top: s.lane * SPAN_LANE_HEIGHT, left: `${(s.col / 7) * 100}%`, width: `${(s.length / 7) * 100}%` }}
                  />
                ))}
            </View>
            {hiddenSpans > 0 ? <Text maxFontSizeMultiplier={COMPACT_MAX_SCALE} style={styles.more}>+{hiddenSpans} more</Text> : null}
          </View>
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        scrollEnabled={scrollEnabled && !draftDragging}
        onScroll={onScrollY ? (e) => onScrollY(e.nativeEvent.contentOffset.y) : undefined}
        scrollEventThrottle={32}
        contentContainerStyle={{ paddingVertical: 8, paddingBottom: selectionMode ? TOOLBAR_CLEARANCE : 8 }}
      >
        <View style={[styles.grid, { height: GRID_HEIGHT }]}>
          <HourGutter />
          <View style={styles.columns} onLayout={(e) => setWidth(measuredWidth(e.nativeEvent.layout.width))}>
            <HourLines />
            {width > 0 &&
              perDay.map(({ day, timed }, col) => {
                const hasSelected = timed.some((pos) => selected.includes(pos.occ.key));
                const hasDraft = !!draft && isSameDay(draft.range.start, day);
                return (
                  <View
                    key={col}
                    style={[
                      styles.dayColumn,
                      { left: col * colWidth, width: colWidth },
                      isWeekend(day) && styles.weekendColumn,
                      dayKey(day) === today && styles.todayColumn,
                      // Keep dragged events above the neighbouring columns they slide over.
                      (hasSelected || hasDraft) && styles.raisedColumn,
                    ]}
                  >
                    <Pressable
                      style={[StyleSheet.absoluteFill, styles.slot]}
                      onPress={(e) =>
                        selectionMode ? done() : onPressSlot(atMinutes(day, slotMinutesFromPress(e)), { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })
                      }
                    />
                    {timed.map((pos, i) => {
                      const inner = colWidth - 2;
                      if (isFoldBlock(pos.occ)) {
                        const fold = foldOf(pos.occ)!;
                        return (
                          <FoldBlock
                            key={pos.occ.key}
                            occ={pos.occ}
                            height={pos.height}
                            compact
                            onToggle={() => onToggleFold(fold)}
                            style={{ top: pos.top, height: pos.height - 1, left: 1, width: inner - 1 }}
                          />
                        );
                      }
                      const isSelected = selected.includes(pos.occ.key);
                      const { left, width: blockWidth } = placeX(pos, inner);
                      return (
                        // By place, so a page that moves to another week fills in the same blocks. A checked
                        // one is keyed by its event, since it must stay itself while it's dragged about.
                        <WeekBlock
                          key={isSelected ? pos.occ.key : i}
                          occ={pos.occ}
                          top={pos.top}
                          height={pos.height}
                          left={1 + left}
                          width={blockWidth - 1}
                          selected={isSelected}
                          selectionMode={selectionMode}
                          handlers={handlers}
                          offset={offset}
                        />
                      );
                    })}
                    {dayKey(day) === today ? <NowLine /> : null}
                    {hasDraft ? (
                      <DraftBlock
                        draft={draft}
                        day={day}
                        left={1}
                        width={colWidth - 3}
                        columnWidth={colWidth}
                        minDays={-col}
                        maxDays={6 - col}
                        compact
                        onDragging={setDraftDragging}
                      />
                    ) : null}
                  </View>
                );
              })}
          </View>
        </View>
      </ScrollView>

      {selectionMode ? (
        <SelectionToolbar
          count={selected.length}
          summary={summary}
          hasPending={hasPending}
          hasRecurring={selectedHasRecurring}
          showDayNudges
          onMove={move}
          onDelete={() => {
            onDeleteEvents(selectedOccurrences());
            cancel();
          }}
          onCancel={cancel}
          onDone={done}
        />
      ) : null}
    </View>
  );
});

const useStyles = createStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  headerRow: { flexDirection: 'row', paddingTop: 2, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  dayHeader: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 2, borderRadius: 8 },
  dayHeaderHover: { backgroundColor: colors.surfaceAlt },
  dayHeaderPressed: { opacity: 0.7 },
  dow: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  dowWeekend: { color: colors.textFaint },
  todayText: { color: colors.text },
  dateBadge: { width: 32, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  dateBadgeToday: { backgroundColor: colors.primary },
  dateText: { fontSize: 17, fontFamily: fonts.medium, color: colors.text },
  dateTextToday: { color: colors.onPrimary },
  allDayRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, paddingVertical: 3 },
  allDayGutter: { justifyContent: 'center', alignItems: 'flex-end', paddingRight: 8 },
  allDayLabel: { fontSize: 11, color: colors.textFaint },
  allDayBars: { flex: 1, paddingHorizontal: 1 },
  more: { fontSize: 10, color: colors.textMuted, paddingLeft: 4 },
  grid: { flexDirection: 'row' },
  columns: { flex: 1 },
  // Clicking empty time shouldn't leave a focus ring around the whole column.
  slot: { outlineWidth: 0 },
  dayColumn: { position: 'absolute', top: 0, bottom: 0, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  weekendColumn: { backgroundColor: colors.weekend },
  todayColumn: { backgroundColor: colors.todayTint },
  raisedColumn: { zIndex: 5 },
  block: { position: 'absolute', borderRadius: 6, paddingHorizontal: 3, paddingVertical: 2, justifyContent: 'center', overflow: 'hidden' },
  blockSelected: { borderWidth: 2 },
  checkboxCorner: { alignSelf: 'flex-end', marginBottom: 1 },
  blockText: { fontSize: 11, fontWeight: '500' },
}));
