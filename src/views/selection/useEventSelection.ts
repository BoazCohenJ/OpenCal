import { addDays, addMinutes } from 'date-fns';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView } from 'react-native';
import type { Occurrence } from '../../services/occurrences';
import { PX_PER_MIN } from '../layout';

const SNAP_MINUTES = 15;

export interface MoveDelta {
  days: number;
  minutes: number;
}

export interface DragHandlers {
  onStart: () => void;
  onMove: (dx: number, dy: number) => void;
  /** null when the gesture was cancelled or was a tap. */
  onEnd: (dx: number | null, dy: number | null) => void;
}

const NO_DELTA: MoveDelta = { days: 0, minutes: 0 };
const isZero = (d: MoveDelta) => !d.days && !d.minutes;
const sameDelta = (a: MoveDelta, b: MoveDelta) => a.days === b.days && a.minutes === b.minutes;
const addDelta = (a: MoveDelta, b: MoveDelta): MoveDelta => ({ days: a.days + b.days, minutes: a.minutes + b.minutes });

/** Days are added as calendar days (a 9:00 event stays at 9:00 across DST), then minutes. */
export const shiftDate = (d: Date, { days, minutes }: MoveDelta): Date => addMinutes(addDays(d, days), minutes);

/** A checked occurrence and the move staged for it (not saved until Done). */
export interface PendingMove {
  occurrence: Occurrence;
  delta: MoveDelta;
}

/** A checked occurrence, as passed to Delete. */
export interface SelectedOccurrence {
  eventId: string;
  occurrenceStart: Date;
}

type Picked = Record<string, PendingMove>;

/**
 * Selection state, staged moves and drag handling. `columnWidth` enables sideways day moves (Week
 * view); pass 0 for vertical-only (Day view). When `resetKey` changes (another day/week, or the page
 * stops being the one on screen) or the view unmounts, staged moves are saved and the selection ends.
 *
 * `displayed` is `occurrences` with staged moves applied, for drawing.
 */
export function useEventSelection({
  resetKey,
  columnWidth,
  occurrences,
  onCommitMoves,
  onSelectionModeChange,
}: {
  resetKey: string;
  columnWidth: number;
  occurrences: Occurrence[];
  onCommitMoves: (moves: PendingMove[]) => void;
  onSelectionModeChange?: (active: boolean) => void;
}) {
  const [picked, setPickedState] = useState<Picked>({});
  // Mirrors `picked` synchronously so the leave/unmount cleanup sees the latest staged moves.
  const pickedRef = useRef<Picked>({});
  const setPicked = (update: (prev: Picked) => Picked) => {
    const next = update(pickedRef.current);
    pickedRef.current = next;
    setPickedState(next);
  };
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [dragDelta, setDragDelta] = useState<MoveDelta>(NO_DELTA);
  const [offset] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const lastDelta = useRef(NO_DELTA);
  const selected = Object.keys(picked);
  const selectionMode = selected.length > 0;
  const pending = Object.values(picked).filter((m) => !isZero(m.delta));

  useEffect(() => onSelectionModeChange?.(selectionMode), [selectionMode, onSelectionModeChange]);
  useEffect(() => () => onSelectionModeChange?.(false), [onSelectionModeChange]);

  const latest = useRef({ onCommitMoves, columnWidth });
  useLayoutEffect(() => {
    latest.current = { onCommitMoves, columnWidth };
  });

  /** Saves staged moves (if any) and ends the selection. */
  const done = () => {
    const moves = Object.values(pickedRef.current).filter((m) => !isZero(m.delta));
    setPicked(() => ({}));
    if (moves.length) latest.current.onCommitMoves(moves);
  };
  const cancel = () => setPicked(() => ({}));

  // Leaving the day/week (or unmounting) counts as Done, so staged moves are never lost.
  useEffect(
    () => () => {
      const moves = Object.values(pickedRef.current).filter((m) => !isZero(m.delta));
      pickedRef.current = {};
      setPickedState({});
      if (moves.length) latest.current.onCommitMoves(moves);
    },
    [resetKey],
  );

  /** Stages a move for every checked occurrence. */
  const move = (d: MoveDelta) => {
    if (isZero(d)) return;
    setPicked((prev) => Object.fromEntries(Object.entries(prev).map(([k, m]) => [k, { ...m, delta: addDelta(m.delta, d) }])));
  };
  const moveRef = useRef(move);
  useLayoutEffect(() => {
    moveRef.current = move;
  });

  const [drag] = useState<DragHandlers>(() => {
    const toDelta = (dx: number, dy: number): MoveDelta => {
      const w = latest.current.columnWidth;
      return {
        days: w > 0 ? Math.round(dx / w) : 0,
        minutes: Math.round(dy / PX_PER_MIN / SNAP_MINUTES) * SNAP_MINUTES,
      };
    };
    const reset = () => {
      offset.setValue({ x: 0, y: 0 });
      lastDelta.current = NO_DELTA;
      setDragDelta(NO_DELTA);
      setScrollEnabled(true);
    };
    return {
      onStart: () => {
        lastDelta.current = NO_DELTA;
        setScrollEnabled(false);
      },
      onMove: (dx, dy) => {
        const d = toDelta(dx, dy);
        offset.setValue({ x: d.days * latest.current.columnWidth, y: d.minutes * PX_PER_MIN });
        if (!sameDelta(d, lastDelta.current)) {
          lastDelta.current = d;
          setDragDelta(d);
        }
      },
      onEnd: (dx, dy) => {
        if (dx !== null && dy !== null) moveRef.current(toDelta(dx, dy));
        reset();
      },
    };
  });

  /** Long-press: start a new selection with this occurrence. */
  const select = (occ: Occurrence) => setPicked(() => ({ [occ.key]: { occurrence: occ, delta: NO_DELTA } }));
  /** Tap in selection mode: check, or uncheck (dropping its staged move). */
  const toggle = (occ: Occurrence) =>
    setPicked((prev) => {
      if (!(occ.key in prev)) return { ...prev, [occ.key]: { occurrence: occ, delta: NO_DELTA } };
      const next = { ...prev };
      delete next[occ.key];
      return next;
    });
  /** The checked occurrences as originally scheduled, for Delete. */
  const selectedOccurrences = (): SelectedOccurrence[] =>
    Object.values(picked).map((m) => ({ eventId: m.occurrence.event.id, occurrenceStart: m.occurrence.start }));

  // Draw checked occurrences where their staged moves put them (same key, so they stay checked).
  const displayed = useMemo(
    () =>
      Object.keys(picked).length === 0
        ? occurrences
        : occurrences.map((o) => {
            const m = picked[o.key];
            return m && !isZero(m.delta) ? { ...o, start: shiftDate(o.start, m.delta), end: shiftDate(o.end, m.delta) } : o;
          }),
    [occurrences, picked],
  );

  // What the toolbar shows: the live drag, else the staged move when every checked item shares it.
  const staged = Object.values(picked).map((m) => m.delta);
  const summary: MoveDelta | 'mixed' =
    !isZero(dragDelta) ? dragDelta : staged.length && staged.every((d) => sameDelta(d, staged[0]!)) ? staged[0]! : 'mixed';

  return {
    selected,
    selectionMode,
    hasPending: pending.length > 0,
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
  };
}

/** The toolbar's usual height, until it has been measured (it grows with the text size). */
const TOOLBAR_HEIGHT = 210;
const TOOLBAR_GAP = 16;
/** Space above midnight in the scrolling grid. */
const GRID_PADDING = 8;

/** Where a block sits on the grid. */
interface Block {
  top: number;
  height: number;
}

/**
 * Keeps the bars at the bottom from covering the event they are about: room to scroll below the last
 * hour, and a scroll up when the event just picked, or the new one just placed, would end up behind one.
 */
export function useToolbarRoom(
  scrollRef: React.RefObject<ScrollView | null>,
  picked: Block | undefined,
  /** The new event being placed, left out while it's dragged. */
  draft: Block | undefined,
  onScrollY?: (y: number) => void,
) {
  const [toolbarHeight, setToolbarHeight] = useState(TOOLBAR_HEIGHT);
  const scrollY = useRef(0);
  const viewHeight = useRef(0);
  const selecting = picked !== undefined;
  const draftTop = draft?.top;
  // The new event's bar takes its room from the grid; on a wide screen there is no bar and nothing moves.
  const shrunk = useRef(false);
  const latest = useRef({ picked, draft });
  useLayoutEffect(() => {
    latest.current = { picked, draft };
  });

  const [reveal] = useState(() => (block: Block | undefined, covered: number) => {
    if (!block || viewHeight.current === 0) return;
    // An event taller than the room left shows its start.
    const y = Math.min(block.top + block.height + GRID_PADDING - (viewHeight.current - covered), block.top);
    if (y > scrollY.current) scrollRef.current?.scrollTo({ y, animated: true });
  });

  useEffect(() => {
    if (selecting) reveal(latest.current.picked, toolbarHeight + TOOLBAR_GAP);
  }, [selecting, toolbarHeight, reveal]);
  useEffect(() => {
    if (draftTop !== undefined && shrunk.current) reveal(latest.current.draft, GRID_PADDING);
  }, [draftTop, reveal]);

  return {
    paddingBottom: toolbarHeight + TOOLBAR_GAP,
    onToolbarHeight: setToolbarHeight,
    onLayout: (e: LayoutChangeEvent) => {
      const { height } = e.nativeEvent.layout;
      if (height === viewHeight.current) return;
      shrunk.current = height < viewHeight.current;
      viewHeight.current = height;
      if (shrunk.current) reveal(latest.current.draft, GRID_PADDING);
    },
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.current = e.nativeEvent.contentOffset.y;
      onScrollY?.(scrollY.current);
    },
  };
}
