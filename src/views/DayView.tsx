import { isSameDay } from 'date-fns';
import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { GestureResponderEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { EventPill } from '../components/EventPill';
import { EventGlyph, eventIconKey, Icon } from '../components/Icon';
import { foldOf, isFoldBlock, type FoldInfo } from '../services/fold';
import type { Occurrence } from '../services/occurrences';
import { createStyles } from '../theme';
import { readableOn } from '../utils/color';
import { atMinutes, dayKey, formatTime, minutesSinceMidnight } from '../utils/dates';
import { eventLabel } from '../utils/format';
import { DraftBlock, type DraftProps } from './draft';
import { FoldBlock } from './FoldBlock';
import { layoutTimed, placeX, PX_PER_MIN, slotMinutesFromPress, spanInfo } from './layout';
import { SelectableBlock, SelectionCheckbox, SelectionToolbar, TOOLBAR_CLEARANCE, useBlockHandlers, useEventSelection, type BlockProps, type PendingMove, type SelectedOccurrence } from './selection';
import { GRID_HEIGHT, GUTTER_WIDTH, HourGutter, HourLines, measuredWidth, NowLine, type TimeGridHandle } from './TimeGrid';

function EventContent({ occ, height, selectionMode, selected }: { occ: Occurrence; height: number; selectionMode: boolean; selected: boolean }) {
  const styles = useStyles();
  const tall = height >= 44;
  const fg = readableOn(occ.color);
  return (
    <View style={[styles.blockInner, tall && styles.blockInnerTall]}>
      {selectionMode ? <SelectionCheckbox color={occ.color} checked={selected} /> : null}
      <View style={styles.blockBody}>
        <View style={styles.titleRow}>
          {eventIconKey(occ.event.emoji) ? <EventGlyph value={occ.event.emoji} size={13} color={fg} /> : null}
          <Text numberOfLines={tall ? 2 : 1} style={[styles.blockTitle, { color: fg }]}>
            {eventLabel(occ.event)}
          </Text>
          {!tall ? (
            <Text numberOfLines={1} style={[styles.inlineTime, { color: fg }]}>
              {formatTime(occ.start)}
            </Text>
          ) : null}
        </View>
        {tall ? (
          <Text numberOfLines={1} style={[styles.blockMeta, { color: fg }]}>
            {formatTime(occ.start)} – {formatTime(occ.end)}
            {occ.event.location ? ` · ${occ.event.location}` : ''}
          </Text>
        ) : null}
      </View>
      {occ.event.recurrenceRule ? <Icon name="repeat" size={12} color={fg} /> : null}
    </View>
  );
}

/** One event on the day. Memoized, so an edit or a swipe draws only the blocks that changed. */
const DayBlock = React.memo(function DayBlock({ occ, top, height, left, width, selected, selectionMode, handlers, offset }: BlockProps) {
  const styles = useStyles();
  return (
    <SelectableBlock
      style={[styles.block, { top, height: height - 2, left, width, backgroundColor: occ.color }]}
      selectedStyle={[styles.blockSelected, { borderColor: readableOn(occ.color) }]}
      selected={selected}
      selectionMode={selectionMode}
      drag={handlers.drag}
      offset={offset}
      onOpen={() => handlers.open(occ)}
      onToggle={() => handlers.toggle(occ)}
      onLongPress={() => handlers.select(occ)}
      accessibilityLabel={occ.event.title}
    >
      <EventContent occ={occ} height={height} selectionMode={selectionMode} selected={selected} />
    </SelectableBlock>
  );
});

export const DayView = React.memo(function DayView({
  today,
  pageWidth,
  date,
  occurrences,
  onPressEvent,
  onPressSlot,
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
  date: Date;
  occurrences: Occurrence[];
  onPressEvent: (o: Occurrence) => void;
  /** `point` is where the tap landed in the window. */
  onPressSlot: (start: Date, point: { x: number; y: number }) => void;
  /** Unfolds or folds a calendar's block (see services/fold). */
  onToggleFold: (fold: FoldInfo) => void;
  /** The new-event pill, drawn when it falls on this day. */
  draft?: DraftProps | null;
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
  const key = dayKey(date);
  // Known from the page's width before the first layout, so the events are there in the first frame.
  const [columnWidth, setColumnWidth] = useState(() => Math.max(0, pageWidth - GUTTER_WIDTH));
  const scrollRef = useRef<ScrollView>(null);
  const isToday = key === today;
  // Vertical-only drags here (columnWidth 0): sideways swipes change the day.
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
  } = useEventSelection({ resetKey: `${key}:${active}`, columnWidth: 0, occurrences, onCommitMoves, onSelectionModeChange });
  const handlers = useBlockHandlers({ open: onPressEvent, toggle, select, drag });
  const [draftDragging, setDraftDragging] = useState(false);
  const allDay = useMemo(() => displayed.filter((o) => o.event.isAllDay), [displayed]);
  const timed = useMemo(() => layoutTimed(displayed.filter((o) => !o.event.isAllDay), date), [displayed, date]);

  useImperativeHandle(ref, () => ({
    scrollToY: (y) => scrollRef.current?.scrollTo({ y, animated: false }),
    endSelection: () => {
      if (!selectionMode) return false;
      done();
      return true;
    },
  }));

  useEffect(() => {
    const minutes = isSameDay(date, new Date()) ? Math.max(0, minutesSinceMidnight(new Date()) - 90) : 7 * 60;
    const id = setTimeout(() => scrollRef.current?.scrollTo({ y: minutes * PX_PER_MIN, animated: false }), 50);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const handleSlotPress = (e: GestureResponderEvent) => {
    // Tapping empty space ends selection like Done (staged moves are saved).
    if (selectionMode) {
      done();
      return;
    }
    onPressSlot(atMinutes(date, slotMinutesFromPress(e)), { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
  };

  const selectedHasRecurring = timed.some((p) => selected.includes(p.occ.key) && p.occ.event.recurrenceRule);

  return (
    <View style={styles.container}>
      {allDay.length > 0 ? (
        <View style={styles.allDay}>
          <Text style={styles.allDayLabel}>ALL DAY</Text>
          <View style={styles.allDayList}>
            {allDay.map((o) => {
              const span = spanInfo(o, date);
              return (
                <EventPill
                  key={o.key}
                  occ={o}
                  variant="solid"
                  suffix={span ? `${span.current}/${span.total}` : undefined}
                  onPress={() => onPressEvent(o)}
                />
              );
            })}
          </View>
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        scrollEnabled={scrollEnabled && !draftDragging}
        onScroll={onScrollY ? (e) => onScrollY(e.nativeEvent.contentOffset.y) : undefined}
        scrollEventThrottle={32}
        contentContainerStyle={{ paddingVertical: 8, paddingBottom: selectionMode ? TOOLBAR_CLEARANCE : 24 }}
      >
        <View style={[styles.grid, { height: GRID_HEIGHT }]}>
          <HourGutter />
          <View style={styles.column} onLayout={(e) => setColumnWidth(measuredWidth(e.nativeEvent.layout.width))}>
            <HourLines />
            <Pressable style={[StyleSheet.absoluteFill, styles.slot]} onPress={handleSlotPress} accessibilityLabel="Add event at this time" />
            {columnWidth > 0 &&
              timed.map((pos, i) => {
                const inner = columnWidth - 8;
                if (isFoldBlock(pos.occ)) {
                  const fold = foldOf(pos.occ)!;
                  return (
                    <FoldBlock
                      key={pos.occ.key}
                      occ={pos.occ}
                      height={pos.height}
                      onToggle={() => onToggleFold(fold)}
                      style={{ top: pos.top, height: pos.height - 2, left: 2, width: inner - 1 }}
                    />
                  );
                }
                const isSelected = selected.includes(pos.occ.key);
                const { left, width } = placeX(pos, inner);
                return (
                  // By place, so a page that moves to another day fills in the same blocks. A checked
                  // one is keyed by its event, since it must stay itself while it's dragged about.
                  <DayBlock
                    key={isSelected ? pos.occ.key : i}
                    occ={pos.occ}
                    top={pos.top}
                    height={pos.height}
                    left={2 + left}
                    width={width - 3}
                    selected={isSelected}
                    selectionMode={selectionMode}
                    handlers={handlers}
                    offset={offset}
                  />
                );
              })}
            {isToday ? <NowLine /> : null}
            {draft && columnWidth > 0 && isSameDay(draft.range.start, date) ? (
              <DraftBlock draft={draft} day={date} left={2} width={columnWidth - 8} onDragging={setDraftDragging} />
            ) : null}
          </View>
        </View>
      </ScrollView>

      {selectionMode ? (
        <SelectionToolbar
          count={selected.length}
          summary={summary}
          hasPending={hasPending}
          hasRecurring={selectedHasRecurring}
          showDayNudges={false}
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
  allDay: { padding: 12, gap: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  allDayLabel: { fontSize: 10, fontWeight: '700', color: colors.textFaint, letterSpacing: 1.4 },
  allDayList: { gap: 4 },
  grid: { flexDirection: 'row' },
  // Clicking empty time shouldn't leave a focus ring around the whole column.
  slot: { outlineWidth: 0 },
  column: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  block: {
    position: 'absolute',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 3,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  blockSelected: { borderWidth: 2 },
  blockInner: { flexDirection: 'row', gap: 6, flex: 1, alignItems: 'center' },
  blockInnerTall: { alignItems: 'flex-start', paddingVertical: 3 },
  blockBody: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  blockTitle: { flexShrink: 1, fontSize: 13, fontWeight: '700' },
  inlineTime: { fontSize: 11, fontWeight: '600', opacity: 0.85, fontVariant: ['tabular-nums'] },
  blockMeta: { fontSize: 11, fontWeight: '600', marginTop: 2, opacity: 0.9, fontVariant: ['tabular-nums'] },
}));
