import { isSameDay } from 'date-fns';
import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { GestureResponderEvent, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { CappedText } from '../components/CappedText';
import { EventPill } from '../components/EventPill';
import { EventGlyph, eventIconKey, Icon } from '../components/Icon';
import { COMPACT_MAX_SCALE } from '../components/SpanBar';
import { foldOf, isFoldBlock, type FoldInfo } from '../services/fold';
import type { Occurrence } from '../services/occurrences';
import { createStyles } from '../theme';
import { deepText, softBg } from '../utils/color';
import { atMinutes, dayKey, formatTime, minutesSinceMidnight } from '../utils/dates';
import { eventLabel } from '../utils/format';
import { DraftBlock, draftPlace, type DraftProps } from './draft';
import { FoldBlock } from './FoldBlock';
import { layoutTimed, placeX, PX_PER_MIN, slotMinutesFromPress, spanInfo } from './layout';
import { SelectableBlock, SelectionCheckbox, SelectionToolbar, useBlockHandlers, useEventSelection, useToolbarRoom, type BlockProps, type PendingMove, type SelectedOccurrence } from './selection';
import { GRID_HEIGHT, gridTextScale, GUTTER_WIDTH, HourGutter, HourLines, linesIn, measuredWidth, NowLine, type TimeGridHandle } from './TimeGrid';

const TITLE_LINE = 18;
const META_LINE = 15;
/** Space above and below the text of an event with a line for its time. */
const BLOCK_PAD = 4;
/** Side by side events narrower than this give their whole width to the title. */
const ROOM_FOR_TIME = 150;

/** `height` and `width` are the drawn block's. The text is what fits in them, so nothing gets cut. */
function EventContent({ occ, height, width, selectionMode, selected }: { occ: Occurrence; height: number; width: number; selectionMode: boolean; selected: boolean }) {
  const styles = useStyles();
  const metaHeight = META_LINE * gridTextScale();
  const tall = height >= TITLE_LINE * gridTextScale() + metaHeight + BLOCK_PAD * 2;
  const timed = width >= ROOM_FOR_TIME;
  const titleLines = tall ? linesIn(height - BLOCK_PAD * 2 - (timed ? metaHeight : 0), TITLE_LINE, timed ? 2 : 4) : 1;
  const fg = deepText(occ.color);
  return (
    <View style={[styles.blockInner, tall && styles.blockInnerTall]}>
      {selectionMode ? <SelectionCheckbox color={occ.color} checked={selected} /> : null}
      <View style={styles.blockBody}>
        <View style={styles.titleRow}>
          {eventIconKey(occ.event.emoji) ? <EventGlyph value={occ.event.emoji} size={14} color={fg} /> : null}
          <CappedText numberOfLines={titleLines} maxFontSizeMultiplier={COMPACT_MAX_SCALE} style={[styles.blockTitle, height < 24 && styles.blockTitleShort, { color: fg }]}>
            {eventLabel(occ.event)}
          </CappedText>
          {!tall && timed ? (
            <CappedText numberOfLines={1} maxFontSizeMultiplier={COMPACT_MAX_SCALE} style={[styles.inlineTime, { color: fg }]}>
              {formatTime(occ.start)}
            </CappedText>
          ) : null}
        </View>
        {tall && timed ? (
          <CappedText numberOfLines={1} maxFontSizeMultiplier={COMPACT_MAX_SCALE} style={[styles.blockMeta, { color: fg }]}>
            {formatTime(occ.start)} – {formatTime(occ.end)}
            {occ.event.location ? ` · ${occ.event.location}` : ''}
          </CappedText>
        ) : null}
      </View>
      {occ.event.recurrenceRule && timed ? <Icon name="repeat" size={12} color={fg} /> : null}
    </View>
  );
}

/** One event on the day. Memoized, so an edit or a swipe draws only the blocks that changed. */
const DayBlock = React.memo(function DayBlock({ occ, top, height, left, width, selected, selectionMode, handlers, offset }: BlockProps) {
  const styles = useStyles();
  return (
    <SelectableBlock
      style={[styles.block, height < 30 && styles.blockShort, { top, height: height - 2, left, width, backgroundColor: softBg(occ.color) }]}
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
      <EventContent occ={occ} height={height - 2} width={width} selectionMode={selectionMode} selected={selected} />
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

  const toolbarRoom = useToolbarRoom(
    scrollRef,
    timed.find((p) => selected.includes(p.occ.key)),
    draft && !draftDragging && isSameDay(draft.range.start, date) ? draftPlace(draft) : undefined,
    onScrollY,
  );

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
        onLayout={toolbarRoom.onLayout}
        onScroll={toolbarRoom.onScroll}
        scrollEventThrottle={32}
        contentContainerStyle={{ paddingVertical: 8, paddingBottom: selectionMode ? toolbarRoom.paddingBottom : 24 }}
      >
        <View style={[styles.grid, { height: GRID_HEIGHT }]}>
          <HourGutter />
          <View style={styles.column} onLayout={(e) => setColumnWidth(measuredWidth(e.nativeEvent.layout.width))}>
            <HourLines />
            <Pressable style={[StyleSheet.absoluteFill, styles.slot]} onPress={handleSlotPress} accessibilityLabel="Add event at this time" />
            {isToday ? <NowLine behind /> : null}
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
          onHeight={toolbarRoom.onToolbarHeight}
        />
      ) : null}
    </View>
  );
});

const useStyles = createStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  allDay: { paddingLeft: GUTTER_WIDTH + 2, paddingRight: 8, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  allDayList: { gap: 4 },
  grid: { flexDirection: 'row' },
  // Clicking empty time shouldn't leave a focus ring around the whole column.
  slot: { outlineWidth: 0 },
  column: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  block: {
    position: 'absolute',
    borderRadius: 10,
    paddingHorizontal: 10,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  blockShort: { borderRadius: 7 },
  blockSelected: { borderWidth: 2 },
  blockInner: { flexDirection: 'row', gap: 6, flex: 1, alignItems: 'center' },
  blockInnerTall: { alignItems: 'flex-start', paddingVertical: BLOCK_PAD },
  blockBody: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  blockTitle: { flexShrink: 1, fontSize: 14, lineHeight: TITLE_LINE, fontWeight: '600', includeFontPadding: false },
  blockTitleShort: { fontSize: 13, lineHeight: 16 },
  inlineTime: { flexShrink: 0, fontSize: 12, lineHeight: META_LINE, includeFontPadding: false, fontWeight: '400', fontVariant: ['tabular-nums'] },
  blockMeta: { fontSize: 12, lineHeight: META_LINE, includeFontPadding: false, fontWeight: '400', fontVariant: ['tabular-nums'] },
}));
