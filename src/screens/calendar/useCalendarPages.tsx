import {
  addDays,
  addMonths,
  addWeeks,
  differenceInCalendarDays,
  differenceInCalendarMonths,
  differenceInCalendarWeeks,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import React, { startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, StyleSheet } from 'react-native';
import type { ViewMode } from '../../components/ViewMenu';
import { sameOccurrences, type Occurrence } from '../../services/occurrences';
import { dayKey, WEEK_STARTS_ON } from '../../utils/dates';
import { whenIdle } from '../../utils/idle';
import type { TimeGridHandle } from '../../views/TimeGrid';

export interface Range {
  start: Date;
  end: Date;
}

export function rangeFor(mode: ViewMode, cursor: Date): Range {
  if (mode === 'day' || mode === 'schedule') return { start: startOfDay(cursor), end: addDays(startOfDay(cursor), 1) };
  if (mode === 'week') {
    const s = startOfWeek(cursor, { weekStartsOn: WEEK_STARTS_ON });
    return { start: s, end: addDays(s, 7) };
  }
  const s = startOfWeek(startOfMonth(cursor), { weekStartsOn: WEEK_STARTS_ON });
  return { start: s, end: addDays(s, 42) };
}

/** Moves the cursor by `n` periods of the current view (Schedule steps by weeks). */
export const shiftCursor = (mode: ViewMode, c: Date, n: number): Date =>
  n === 0 ? c : mode === 'day' ? addDays(c, n) : mode === 'month' ? addMonths(c, n) : addWeeks(c, n);

export interface PageData {
  cursor: Date;
  range: Range;
  occurrences: Occurrence[];
}

/**
 * Built pages by key, worked out again when the occurrences they came from change. A page that comes
 * out the same is kept as it was, so its (memoized) view isn't drawn again after an edit elsewhere.
 */
function createPageCache() {
  let source: unknown = null;
  let map = new Map<string, PageData>();
  let previous = new Map<string, PageData>();
  return {
    get(from: unknown, key: string, build: () => PageData): PageData {
      if (from !== source) {
        source = from;
        previous = map;
        map = new Map();
      }
      let page = map.get(key);
      if (!page) {
        page = build();
        const before = previous.get(key);
        if (before && sameOccurrences(before.occurrences, page.occurrences)) page = before;
        map.set(key, page);
      }
      return page;
    },
    keepOnly(keys: string[]) {
      map = new Map(keys.flatMap((k) => (map.has(k) ? [[k, map.get(k)!] as const] : [])));
    },
  };
}

/**
 * Which of a view's few page components shows which page. A page keeps its component (and scroll
 * position) while it's on screen or beside it; one that comes in takes over the component of a page
 * that left, so moving on fills in a built page instead of building one and throwing another away.
 */
function assignSlots(before: ReadonlyMap<string, number> | undefined, keys: string[]): Map<string, number> {
  const slots = new Map<string, number>();
  for (const key of keys) {
    const slot = before?.get(key);
    if (slot !== undefined) slots.set(key, slot);
  }
  const used = new Set(slots.values());
  // Components that are already there first, then new ones.
  const free = [...new Set(before?.values() ?? [])].filter((slot) => !used.has(slot));
  let next = 0;
  for (const key of keys) {
    if (slots.has(key)) continue;
    let slot = free.shift();
    if (slot === undefined) {
      while (used.has(next)) next++;
      slot = next;
    }
    used.add(slot);
    slots.set(key, slot);
  }
  return slots;
}

/** The views drawn as pages. Schedule is one long list, so it isn't kept while another view shows. */
export type PagedMode = Exclude<ViewMode, 'schedule'>;
export const PAGED_MODES: PagedMode[] = ['month', 'week', 'day'];

export interface Page extends PageData {
  /** Periods from the current one: 0 is the page on screen. */
  offset: number;
  /** Periods from the page the screen opened on, which is where it sits on the strip. */
  position: number;
  key: string;
  slot: number;
}

/** Names a page, so the same day/week/month keeps its component (and scroll position) as it slides. */
export const pageKey = (mode: ViewMode, c: Date): string =>
  mode === 'month' ? format(c, 'yyyy-MM') : mode === 'week' ? dayKey(startOfWeek(c, { weekStartsOn: WEEK_STARTS_ON })) : dayKey(c);

const pagePosition = (mode: ViewMode, date: Date, origin: Date): number =>
  mode === 'month'
    ? differenceInCalendarMonths(date, origin)
    : mode === 'week'
      ? differenceInCalendarWeeks(date, origin, { weekStartsOn: WEEK_STARTS_ON })
      : differenceInCalendarDays(date, origin);

const CalendarPage = React.memo(function CalendarPage({ pan, position, width, active, children }: {
  pan: Animated.Value;
  position: number;
  width: number;
  active: boolean;
  children: React.ReactNode;
}) {
  // Keep each retained page's animated node and native position unchanged when it becomes active.
  const translateX = useMemo(() => Animated.add(pan, position * width), [pan, position, width]);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX }] }]} pointerEvents={active ? 'auto' : 'none'}>
      {children}
    </Animated.View>
  );
});

/**
 * One view's pages. Out of sight (another view is showing) it keeps what it last drew and ignores
 * everything until `rest` changes, which happens once the calendar has been left alone for a moment.
 */
export const ViewLayer = React.memo(
  function ViewLayer({ view, pages, pan, width, renderPage }: {
    view: PagedMode;
    visible: boolean;
    rest: unknown;
    pages: Page[];
    pan: Animated.Value;
    width: number;
    renderPage: (view: PagedMode, page: Page) => React.ReactNode;
  }) {
    return pages.map((page) => (
      <CalendarPage key={page.slot} pan={pan} position={page.position} width={width} active={page.offset === 0}>
        {renderPage(view, page)}
      </CalendarPage>
    ));
  },
  (before, after) => !after.visible && before.rest === after.rest,
);

const NO_PAGES: Page[] = [];
/** How long the calendar has to be left alone before the other views are drawn out of sight. */
const REST_MS = 500;
/** A view that has just been switched to finishes fading in before the pages beside it are built. */
const SETTLE_MS = 280;

interface UseCalendarPagesOptions {
  mode: ViewMode;
  cursor: Date;
  setCursor: React.Dispatch<React.SetStateAction<Date>>;
  desktop: boolean;
  selectionActive: boolean;
  monthOccurrences: (start: Date, end: Date) => Occurrence[];
  viewOccurrences: (start: Date, end: Date) => Occurrence[];
}

export function useCalendarPages({
  mode,
  cursor,
  setCursor,
  desktop,
  selectionActive,
  monthOccurrences,
  viewOccurrences,
}: UseCalendarPagesOptions) {
  // The header names the period being swiped into as soon as the swipe starts. Tied to the cursor it
  // was set for, so it lapses by itself once that slide has landed.
  const [peek, setPeek] = useState({ dir: 0, at: '' });
  const cursorId = `${mode}:${cursor.getTime()}`;
  // Drop a peek once its page is left, or coming back to that page (back, a tapped day) would
  // revive it and the header would name the neighbour instead of the page on screen.
  if (peek.dir && peek.at !== cursorId) setPeek({ dir: 0, at: '' });
  const peekTo = (dir: -1 | 0 | 1) => setPeek((p) => (p.dir === dir && p.at === cursorId ? p : { dir, at: cursorId }));
  const shown = useMemo(() => (peek.at === cursorId && peek.dir ? shiftCursor(mode, cursor, peek.dir) : cursor), [peek, cursorId, mode, cursor]);
  const range = useMemo(() => rangeFor(mode, shown), [mode, shown]);

  // Day, Week and Month keep neighbouring pages beside the current period, so a swipe drags
  // the neighbour in instead of revealing blank space.
  const [pageWidth, setPageWidth] = useState(0);
  const paging = mode !== 'schedule' && pageWidth > 0;
  // The pages beside the current one wait until the active view is drawn and the JS thread is idle,
  // and mount inside a transition so taps (such as the View button) interrupt them instead of waiting.
  // Reset per view mode so switching views draws only the visible page first.
  // One at a time: the next page, then the previous one.
  const [neighbours, setNeighbours] = useState<Partial<Record<ViewMode, number>>>({});
  const neighbourCount = neighbours[mode] ?? 0;
  useEffect(() => {
    if (!paging || neighbourCount === 2) return;
    return whenIdle(() => startTransition(() => setNeighbours((n) => ({ ...n, [mode]: neighbourCount + 1 }))), neighbourCount ? 0 : SETTLE_MS, 600);
  }, [paging, neighbourCount, mode]);
  const [pageOrigin] = useState(() => cursor);
  const [pan] = useState(() => new Animated.Value(0));
  // Activate the already mounted destination first; build the new offscreen neighbour afterward.
  const deferredCursor = useDeferredValue(cursor);
  // Retained pages keep the same dates and occurrence arrays; memoized month grids skip rendering.
  const [pageCaches] = useState(() => ({ month: createPageCache(), week: createPageCache(), day: createPageCache() }));
  // The page components that are mounted, by view (see assignSlots). Written after each commit.
  const [mountedSlots] = useState(() => new Map<PagedMode, ReadonlyMap<string, number>>());
  /** The pages of `view` for `cursors`, the one on screen being `at`. */
  const buildPages = useCallback(
    (view: PagedMode, cursors: Date[], at: Date): Page[] => {
      const getOccs = view === 'month' ? monthOccurrences : viewOccurrences;
      const slots = assignSlots(mountedSlots.get(view), cursors.map((c) => pageKey(view, c)));
      const cache = pageCaches[view];
      const built = cursors.map((c) => {
        const key = pageKey(view, c);
        const page = cache.get(getOccs, key, () => {
          const r = rangeFor(view, c);
          return { cursor: c, range: r, occurrences: getOccs(r.start, r.end) };
        });
        return { offset: pagePosition(view, c, at), position: pagePosition(view, c, pageOrigin), key, slot: slots.get(key)!, ...page };
      });
      cache.keepOnly(built.map((p) => p.key));
      return built;
    },
    [pageCaches, mountedSlots, pageOrigin, monthOccurrences, viewOccurrences],
  );
  const pages = useMemo<Page[]>(() => {
    if (mode === 'schedule') return [];
    if (!paging || !neighbourCount) return buildPages(mode, [cursor], cursor);
    const current = pageKey(mode, cursor);
    const cursors = (neighbourCount === 1 ? [0, 1] : [0, 1, -1]).map((offset) => shiftCursor(mode, deferredCursor, offset));
    // Jumped somewhere else: its page takes the place of the one that was on screen.
    if (!cursors.some((c) => pageKey(mode, c) === current)) cursors[0] = cursor;
    return buildPages(mode, cursors, cursor);
  }, [buildPages, paging, neighbourCount, mode, cursor, deferredCursor]);
  // The other views, drawn out of sight for the date on screen once the calendar has been left alone
  // for a moment, so switching to one shows it instead of building it.
  const [rest, setRest] = useState<{ mode: ViewMode; pages: Partial<Record<PagedMode, Page[]>> } | null>(null);
  useEffect(() => {
    if (!pageWidth) return;
    return whenIdle(
      () =>
        startTransition(() => {
          const others: Partial<Record<PagedMode, Page[]>> = {};
          for (const view of PAGED_MODES) if (view !== mode) others[view] = buildPages(view, [cursor], cursor);
          setNeighbours((n) => ({ [mode]: n[mode] }));
          setRest({ mode, pages: others });
        }),
      REST_MS,
    );
  }, [pageWidth, mode, cursor, buildPages]);
  // A view just switched away from isn't in `rest` yet; its layer stays mounted as it was.
  const layers = PAGED_MODES.map((view) => ({ view, pages: view === mode ? pages : (rest?.pages[view] ?? NO_PAGES) }));
  useLayoutEffect(() => {
    if (mode !== 'schedule') mountedSlots.set(mode, new Map(pages.map((p) => [p.key, p.slot])));
  }, [mountedSlots, mode, pages]);
  useLayoutEffect(() => {
    if (!rest) return;
    for (const view of PAGED_MODES) {
      const kept = rest.pages[view];
      if (kept && view !== rest.mode) mountedSlots.set(view, new Map(kept.map((p) => [p.key, p.slot])));
    }
  }, [mountedSlots, rest]);
  const currentKey = `${mode}:${pageKey(mode, cursor)}`;
  const position = pagePosition(mode, cursor, pageOrigin);
  const sliding = useRef(false);
  // A step asked for while its neighbour page is still being built; it runs as soon as that page exists.
  const pendingStep = useRef(0);
  useEffect(() => () => pan.stopAnimation(), [pan]);
  useLayoutEffect(() => {
    pan.setValue(-position * pageWidth);
    sliding.current = false;
  }, [currentKey, position, pageWidth, pan]);
  // Vertical scroll of the Day/Week page on screen; neighbours are lined up with it before a slide.
  const scrollY = useRef<number | null>(null);
  const recordScrollY = useCallback((y: number) => {
    scrollY.current = y;
  }, []);
  // Handles of the mounted Day/Week pages by page component (a stable map, mutated from callback refs).
  const [pageHandles] = useState(() => new Map<string, TimeGridHandle>());
  // A stable callback ref per component, so memoized DayView/WeekView skip re-rendering on swipe peeks.
  const [pageRefCallbacks] = useState(() => new Map<string, (handle: TimeGridHandle | null) => void>());
  const refForPage = useCallback(
    (id: string) => {
      let cb = pageRefCallbacks.get(id);
      if (!cb) {
        cb = (handle: TimeGridHandle | null) => {
          if (handle) pageHandles.set(id, handle);
          else pageHandles.delete(id);
        };
        pageRefCallbacks.set(id, cb);
      }
      return cb;
    },
    [pageHandles, pageRefCallbacks],
  );

  // Page transition for jumps (Today, month picker, view switches): a short slide or rise and fade.
  // Steps to a neighbouring page slide the strip instead and skip this.
  const transition = useState(() => new Animated.Value(1))[0];
  const [direction, setDirection] = useState<-1 | 0 | 1>(0);
  const skipFade = useRef(false);
  const cursorMs = cursor.getTime();
  useEffect(() => {
    if (skipFade.current) {
      skipFade.current = false;
      transition.setValue(1);
      return;
    }
    transition.setValue(0);
    Animated.timing(transition, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }).start();
  }, [cursorMs, mode, transition]);

  // Stable animated nodes (see Segmented): only rebuilt when the slide direction changes.
  const bodyMotion = useMemo(
    () => ({
      opacity: transition.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }),
      transform: [
        { translateX: transition.interpolate({ inputRange: [0, 1], outputRange: [direction * 36, 0] }) },
        { translateY: transition.interpolate({ inputRange: [0, 1], outputRange: [direction === 0 ? 10 : 0, 0] }) },
      ],
    }),
    [transition, direction],
  );

  /** A view switch cancels a slide in flight; otherwise its end would shift the new view's date. */
  const stopSliding = useCallback(() => {
    pendingStep.current = 0;
    pan.stopAnimation();
    sliding.current = false;
  }, [pan]);

  const clearPendingStep = useCallback(() => {
    pendingStep.current = 0;
  }, []);

  const syncNeighbours = () => {
    const y = scrollY.current;
    if (y === null) return;
    for (const p of pages) if (p.offset !== 0) pageHandles.get(`${mode}:${p.slot}`)?.scrollToY(y);
  };
  /** One period back or forward: slides the neighbouring page in, then makes it the current one. */
  const step = (dir: 1 | -1) => {
    // A tap on < or > while a slide runs is queued like a swipe, not dropped.
    if (sliding.current) {
      pendingStep.current += dir;
      return;
    }
    if (!paging) {
      setDirection(dir);
      setCursor((c) => shiftCursor(mode, c, dir));
      return;
    }
    if (!pages.some((page) => page.offset === dir)) {
      // Swiping on quickly: wait for the neighbour instead of jumping to it without a slide.
      pendingStep.current += dir;
      return;
    }
    sliding.current = true;
    peekTo(dir);
    syncNeighbours();
    Animated.timing(pan, {
      toValue: -(position + dir) * pageWidth,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    }).start(({ finished }) => {
      if (!finished) {
        sliding.current = false;
        peekTo(0);
        return;
      }
      skipFade.current = true;
      setCursor((c) => shiftCursor(mode, c, dir));
    });
  };
  // Swipe left/right on Day, Week and Month to move by one period. Month cells are small and do not
  // scroll vertically, so claim horizontal intent sooner there to avoid turning swipes into day taps.
  const springBack = () => {
    peekTo(0);
    Animated.spring(pan, {
      toValue: -position * pageWidth, useNativeDriver: true, isInteraction: false, speed: 30, bounciness: 4,
    }).start();
  };
  /** Takes the next queued step once nothing is sliding and its neighbour page exists. */
  const runPending = () => {
    const dir = Math.sign(pendingStep.current) as -1 | 0 | 1;
    if (dir && !sliding.current && pages.some((page) => page.offset === dir)) {
      pendingStep.current -= dir;
      step(dir);
    }
  };
  const previousReady = pages.some((page) => page.offset === -1);
  const nextReady = pages.some((page) => page.offset === 1);
  const swipe = useRef({ enabled: false, mode, pan, position, pageWidth, previousReady, nextReady, step, springBack, syncNeighbours, peekTo, runPending });
  useLayoutEffect(() => {
    swipe.current = {
      enabled: paging && !selectionActive && !desktop, mode, pan, position, pageWidth, previousReady, nextReady, step, springBack, syncNeighbours, peekTo, runPending,
    };
  });
  useEffect(() => swipe.current.runPending(), [pages]);
  // The gesture in progress. PanResponder measures dx from where it took the touch over, so the
  // distance moved before that is kept here; on a busy JS thread a quick swipe can arrive in one batch
  // and be taken over at its very end, which made it look like a tap. While a slide runs or steps are
  // waiting, a swipe only adds to the queue (a new touch used to clear it, dropping swipes in a burst).
  const gesture = useRef({ granted: false, before: 0, queueOnly: false });
  // eslint-disable-next-line react-hooks/refs -- the handlers read refs when a gesture fires, never during render
  const [swipeResponder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => {
        const s = swipe.current;
        const minDistance = s.mode === 'month' ? 8 : 16;
        const horizontalBias = s.mode === 'month' ? 1.3 : 1.8;
        const take = s.enabled && Math.abs(g.dx) > minDistance && Math.abs(g.dx) > Math.abs(g.dy) * horizontalBias;
        if (take && !gesture.current.granted) gesture.current.before = g.dx;
        return take;
      },
      onPanResponderTerminationRequest: () => false,
      // A swipe during a slide (or the render after it) only queues the next step.
      onPanResponderGrant: () => {
        gesture.current.granted = true;
        gesture.current.queueOnly = sliding.current || pendingStep.current !== 0;
        if (gesture.current.queueOnly) return;
        swipe.current.pan.stopAnimation();
        swipe.current.syncNeighbours();
      },
      // Follow the finger by at most one page; a neighbour still being built only gives a little.
      onPanResponderMove: (_, g) => {
        if (gesture.current.queueOnly || sliding.current) return;
        const s = swipe.current;
        const moved = gesture.current.before + g.dx;
        s.peekTo(moved < 0 ? 1 : moved > 0 ? -1 : 0);
        const dx = (moved < 0 && !s.nextReady) || (moved > 0 && !s.previousReady) ? moved * 0.25 : moved;
        s.pan.setValue(-s.position * s.pageWidth + Math.max(-s.pageWidth, Math.min(s.pageWidth, dx)));
      },
      onPanResponderRelease: (_, g) => {
        const { before, queueOnly } = gesture.current;
        gesture.current = { granted: false, before: 0, queueOnly: false };
        const moved = before + g.dx;
        const swiped = Math.abs(moved) > 70 || Math.abs(g.vx) > 0.45;
        const dir = (moved !== 0 ? moved : g.vx) < 0 ? 1 : -1;
        if (queueOnly || sliding.current) {
          if (swiped) pendingStep.current += dir;
          swipe.current.runPending();
          return;
        }
        if (swiped) swipe.current.step(dir);
        else swipe.current.springBack();
      },
      onPanResponderTerminate: () => {
        const { queueOnly } = gesture.current;
        gesture.current = { granted: false, before: 0, queueOnly: false };
        if (!queueOnly && !sliding.current) swipe.current.springBack();
      },
    }),
  );

  const endActiveSelection = useCallback(() => {
    for (const page of pages) if (page.offset === 0 && pageHandles.get(`${mode}:${page.slot}`)?.endSelection()) return true;
    return false;
  }, [pages, pageHandles, mode]);

  return {
    shown,
    range,
    pan,
    rest,
    layers,
    pageWidth,
    setPageWidth,
    bodyMotion,
    swipeResponder,
    setDirection,
    step,
    stopSliding,
    clearPendingStep,
    recordScrollY,
    refForPage,
    endActiveSelection,
  };
}
