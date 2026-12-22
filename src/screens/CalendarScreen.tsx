import {
  addDays,
  addMinutes,
  addMonths,
  addWeeks,
  differenceInCalendarDays,
  differenceInCalendarMonths,
  differenceInCalendarWeeks,
  differenceInMinutes,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  min as earliest,
  setHours,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import React, { Activity, startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Animated, BackHandler, Easing, PanResponder, Platform, Pressable, PressableStateCallbackType, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EventGlyph, Icon } from '../components/Icon';
import { MonthYearSheet } from '../components/MonthYearPicker';
import { QuickCreatePanel, type QuickCreateValues } from '../components/QuickCreatePanel';
import { RepeatDeleteSheet, type RepeatDeleteChoice } from '../components/RepeatDeleteSheet';
import { useToast } from '../components/Toast';
import { InboxButton } from '../components/InboxButton';
import { Button, IconButton, PressableScale, Segmented } from '../components/ui';
import { VIEW_OPTIONS, ViewMenu, type ViewMode } from '../components/ViewMenu';
import { WebSidebar } from '../components/WebSidebar';
import { useCalendarContext } from '../context/CalendarContext';
import type { Event } from '../models/Event';
import type { EventTemplate } from '../models/Template';
import type { ScreenProps } from '../navigation/types';
import { BIRTHDAYS_CALENDAR_ID, birthdayIdOf } from '../services/birthdays';
import { foldKey, foldOccurrences, type FoldInfo } from '../services/fold';
import { occurrenceDayKey } from '../services/eventTimes';
import { buildNewEvent } from '../services/newEvent';
import { sameOccurrences, type Occurrence } from '../services/occurrences';
import { confirmDeleteStamp, eventFromTemplate } from '../services/templates';
import { createStyles, fonts, radius, shadow, spacing, useTheme } from '../theme';
import { deepText } from '../utils/color';
import { useDesktop } from '../utils/desktop';
import { whenIdle } from '../utils/idle';
import { dayKey, formatTime, nextRoundedHour, parseDayKey, parseTimestamp, relativeLabel, WEEK_STARTS_ON } from '../utils/dates';
import { formatDuration } from '../utils/format';
import { newId } from '../utils/id';
import { endRuleBefore } from '../utils/recurrence';
import { DayView } from '../views/DayView';
import type { DraftProps, DraftRange } from '../views/draft';
import { MonthView } from '../views/MonthView';
import { ScheduleView } from '../views/ScheduleView';
import { shiftDate, type PendingMove, type SelectedOccurrence } from '../views/selection';
import type { TimeGridHandle } from '../views/TimeGrid';
import { WeekView } from '../views/WeekView';

interface Range {
  start: Date;
  end: Date;
}

function rangeFor(mode: ViewMode, cursor: Date): Range {
  if (mode === 'day' || mode === 'schedule') return { start: startOfDay(cursor), end: addDays(startOfDay(cursor), 1) };
  if (mode === 'week') {
    const s = startOfWeek(cursor, { weekStartsOn: WEEK_STARTS_ON });
    return { start: s, end: addDays(s, 7) };
  }
  const s = startOfWeek(startOfMonth(cursor), { weekStartsOn: WEEK_STARTS_ON });
  return { start: s, end: addDays(s, 42) };
}

/** Moves the cursor by `n` periods of the current view (Schedule steps by weeks). */
const shiftCursor = (mode: ViewMode, c: Date, n: number): Date =>
  n === 0 ? c : mode === 'day' ? addDays(c, n) : mode === 'month' ? addMonths(c, n) : addWeeks(c, n);

interface PageData {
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
type PagedMode = Exclude<ViewMode, 'schedule'>;
const PAGED_MODES: PagedMode[] = ['month', 'week', 'day'];

interface Page extends PageData {
  /** Periods from the current one: 0 is the page on screen. */
  offset: number;
  /** Periods from the page the screen opened on, which is where it sits on the strip. */
  position: number;
  key: string;
  slot: number;
}

/**
 * One view's pages. Out of sight (another view is showing) it keeps what it last drew and ignores
 * everything until `rest` changes, which happens once the calendar has been left alone for a moment.
 */
const ViewLayer = React.memo(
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

/** Names a page, so the same day/week/month keeps its component (and scroll position) as it slides. */
const pageKey = (mode: ViewMode, c: Date): string =>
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

/** The view and date a widget link asks for (see Calendar's route params); unset parts stay as they are. */
function fromLink(params: { mode?: string; date?: string } | undefined): { mode?: ViewMode; date?: Date } {
  const mode = VIEW_OPTIONS.find((o) => o.value === params?.mode)?.value;
  const date = params?.date ? parseDayKey(params.date) : undefined;
  return { mode, date: date && !Number.isNaN(date.getTime()) ? date : undefined };
}

const NO_PAGES: Page[] = [];
/** How long the calendar has to be left alone before the other views are drawn out of sight. */
const REST_MS = 500;

/** A view that has just been switched to finishes fading in before the pages beside it are built. */
const SETTLE_MS = 280;

interface RepeatItem {
  event: Event;
  /** The event's own date (see occurrenceDayKey) of the occurrence it was selected by, at local midnight. */
  day: Date;
}

export function CalendarScreen({ navigation, route }: ScreenProps<'Calendar'>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const {
    calendars,
    calendarsById,
    visibleCalendarIds,
    getOccurrences,
    events,
    saveEvent,
    saveEvents,
    deleteEvent,
    deleteEvents,
    templates,
    deleteTemplate,
    birthdays,
    getEffectiveColor,
    notificationPrefs,
    defaultEventMinutes,
    defaultCalendarId,
    showAllEvents,
  } = useCalendarContext();
  const showToast = useToast();
  const [mode, setMode] = useState<ViewMode>(() => fromLink(route.params).mode ?? 'month');
  const [cursor, setCursor] = useState(() => startOfDay(fromLink(route.params).date ?? new Date()));
  // A widget link while the app is open brings new params: go to that view and date.
  const [seenParams, setSeenParams] = useState(route.params);
  if (route.params !== seenParams) {
    setSeenParams(route.params);
    const link = fromLink(route.params);
    if (link.mode) setMode(link.mode);
    if (link.date) setCursor(startOfDay(link.date));
  }
  const [selectionActive, setSelectionActive] = useState(false);
  // The new-event pill from tapping an empty time, with what the desktop panel has typed so far.
  // It belongs to the page it was made on and disappears when the view or date changes.
  const [draft, setDraft] = useState<(DraftRange & QuickCreateValues & { page: string; anchor: { x: number; y: number } }) | null>(null);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  // On desktop the month picker drops down from the toolbar title.
  const monthTitleRef = useRef<View>(null);
  const [monthAnchor, setMonthAnchor] = useState<{ x: number; y: number } | null>(null);
  const openMonthPicker = () => {
    const title = monthTitleRef.current;
    if (!desktop || !title) return setMonthPickerOpen(true);
    title.measureInWindow((x, y, _w, h) => {
      setMonthAnchor({ x: x - spacing.md, y: y + h + spacing.sm });
      setMonthPickerOpen(true);
    });
  };
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  // Folded calendars (see services/fold): the calendar/day pairs tapped open. Month always shows
  // blocks folded, since a tap there opens the day.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());
  const toggleFold = useCallback((fold: FoldInfo) => {
    setUnfolded((prev) => {
      const key = foldKey(fold.calendarId, fold.day);
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const monthOccurrences = useCallback(
    (start: Date, end: Date) => foldOccurrences(getOccurrences(start, end), calendarsById, { unfoldAll: showAllEvents }),
    [getOccurrences, calendarsById, showAllEvents],
  );
  const viewOccurrences = useCallback(
    (start: Date, end: Date) => foldOccurrences(getOccurrences(start, end), calendarsById, { unfoldAll: showAllEvents, expanded: unfolded }),
    [getOccurrences, calendarsById, showAllEvents, unfolded],
  );
  // Bulk delete waiting on answers for its repeating events (one sheet per event).
  const [repeatQueue, setRepeatQueue] = useState<{ plain: Event[]; repeating: RepeatItem[]; choices: RepeatDeleteChoice[] } | null>(
    null,
  );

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

  // Views left by switching (menu, or a tapped day in Month or Week), so Android back returns to them.
  const viewHistory = useRef<{ mode: ViewMode; cursor: Date }[]>([]);
  const viewNow = useRef({ mode, cursor });
  useLayoutEffect(() => {
    viewNow.current = { mode, cursor };
  });
  // A widget link starts a fresh trail: back from where it landed leaves the app.
  useEffect(() => {
    viewHistory.current = [];
  }, [seenParams]);
  const rememberView = useCallback((next: ViewMode) => {
    const current = viewNow.current;
    if (next === current.mode) return;
    const history = viewHistory.current;
    history.push(current);
    if (history.length > 30) history.shift();
  }, []);
  /** A view switch cancels a slide in flight; otherwise its end would shift the new view's date. */
  const stopSliding = useCallback(() => {
    pendingStep.current = 0;
    pan.stopAnimation();
    sliding.current = false;
  }, [pan]);
  // Android back closes what is open on the calendar first (selection, the new-event pill), then
  // steps back through the views. Read through a ref so the listener always sees this render.
  const onBack = useRef<() => boolean>(() => false);
  useLayoutEffect(() => {
    onBack.current = () => {
      for (const page of pages) if (page.offset === 0 && pageHandles.get(`${mode}:${page.slot}`)?.endSelection()) return true;
      // Only a pill on the page on screen; one left on another page is already hidden.
      if (draft?.page === `${mode}:${dayKey(cursor)}`) {
        setDraft(null);
        return true;
      }
      const previous = viewHistory.current.pop();
      if (!previous) return false;
      stopSliding();
      setDirection(0);
      setMode(previous.mode);
      setCursor(previous.cursor);
      return true;
    };
  });
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => onBack.current());
      return () => sub.remove();
    }, []),
  );

  const changeMode = (m: ViewMode) => {
    stopSliding();
    rememberView(m);
    setDirection(0);
    setMode(m);
  };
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

  const goToday = () => {
    pendingStep.current = 0;
    const today = startOfDay(new Date());
    setDirection(today < cursor ? -1 : 1);
    setCursor(today);
  };

  /** From the month picker: the current month jumps to today, any other to its 1st. */
  const jumpToMonth = (month: Date) => {
    setMonthPickerOpen(false);
    const target = isSameMonth(month, new Date()) ? startOfDay(new Date()) : startOfMonth(month);
    if (target.getTime() === cursor.getTime()) return;
    setDirection(target < cursor ? -1 : 1);
    setCursor(target);
  };

  const now = new Date();
  const title =
    mode === 'schedule'
      ? format(shown, 'MMMM')
      : mode === 'day'
      ? format(shown, 'EEEE')
      : mode === 'week'
        ? `${format(range.start, 'MMM d')} – ${format(endOfWeek(range.start, { weekStartsOn: WEEK_STARTS_ON }), 'd')}`
        : format(shown, 'MMMM');
  const eyebrow =
    mode === 'schedule'
      ? `From ${format(shown, 'EEE, MMM d')}`
      : mode === 'day'
        ? format(shown, 'MMMM d, yyyy')
        : mode === 'week'
          ? format(range.start, 'MMMM yyyy')
          : format(shown, 'yyyy');
  const showingToday =
    mode === 'day' || mode === 'schedule'
      ? isSameDay(shown, now)
      : mode === 'week'
        ? now >= range.start && now < range.end
        : isSameMonth(shown, now);
  const viewOption = VIEW_OPTIONS.find((o) => o.value === mode)!;
  // Hidden calendars no longer show as chips, so the view button carries a dot while any are off.
  const hiddenCount =
    calendars.filter((c) => !visibleCalendarIds.includes(c.id)).length +
    (birthdays.length && !visibleCalendarIds.includes(BIRTHDAYS_CALENDAR_ID) ? 1 : 0);
  const positionLabel = relativeLabel(mode, mode === 'week' ? range.start : shown, now);

  const defaultStart = (): Date => {
    if (isSameDay(cursor, new Date())) return nextRoundedHour();
    if (mode === 'month' && isSameMonth(cursor, new Date())) return nextRoundedHour();
    return setHours(startOfDay(cursor), 9);
  };

  // Stable, so pages that didn't change can skip re-rendering (MonthView is memoized).
  const openEvent = useCallback(
    (o: Occurrence) => {
      const birthdayId = birthdayIdOf(o.event);
      if (birthdayId) navigation.navigate('BirthdayEdit', { birthdayId });
      else navigation.navigate('EventEdit', { eventId: o.event.id, occurrenceStart: o.start.toISOString() });
    },
    [navigation],
  );
  const openDay = useCallback(
    (d: Date) => {
      stopSliding();
      rememberView('day');
      setDirection(0);
      setCursor(startOfDay(d));
      setMode('day');
    },
    [rememberView, stopSliding],
  );

  /** Dropping a stamp on a tapped slot adds the event right away; the toast offers Undo. */
  const lastDrop = useRef('');
  const dropStamp = (template: EventTemplate, start: Date) => {
    const calendar = calendarsById[template.calendarId] ?? calendarsById[defaultCalendarId];
    if (!calendar) return;
    // Rapid repeat taps on the same slot would otherwise add a copy each.
    const key = `${template.id}@${start.getTime()}`;
    if (lastDrop.current === key) return;
    lastDrop.current = key;
    setTimeout(() => {
      if (lastDrop.current === key) lastDrop.current = '';
    }, 1500);
    const event = eventFromTemplate(template, start, calendar.id);
    saveEvent(event);
    showToast({
      icon: 'check',
      message: `Added ${template.title} · ${template.isAllDay ? format(start, 'EEE, MMM d') : format(start, 'EEE h:mm a')}`,
      actionLabel: 'Undo',
      onAction: () => deleteEvent(event.id),
    });
  };
  const newEventAt = (start: Date) =>
    navigation.navigate('EventEdit', { draft: { startDate: start.toISOString(), endDate: addMinutes(start, defaultEventMinutes).toISOString() } });

  const draftPage = `${mode}:${dayKey(cursor)}`;
  const activeDraft = draft?.page === draftPage ? draft : null;
  const slotContext = useRef({ activeDraft, draftPage, defaultEventMinutes, defaultCalendarId });
  useLayoutEffect(() => {
    slotContext.current = { activeDraft, draftPage, defaultEventMinutes, defaultCalendarId };
  });
  /** Tapping an empty time drops the pill there, or moves the one already showing (keeping its length). */
  const pressSlot = useCallback((start: Date, anchor: { x: number; y: number }) => {
    const { activeDraft: keep, draftPage: page, defaultEventMinutes: defaultMins, defaultCalendarId: calId } = slotContext.current;
    const minutes = keep ? differenceInMinutes(keep.end, keep.start) : defaultMins;
    const end = earliest([addMinutes(start, minutes), addDays(startOfDay(start), 1)]);
    setDraft({ title: '', location: '', calendarId: calId, ...keep, page, start, end, anchor });
  }, []);
  const closeDraft = () => setDraft(null);
  /** Done (phones) or More options (desktop): the full editor, starting from the pill. */
  const openDraftEditor = useCallback(() => {
    const current = slotContext.current.activeDraft;
    if (!current) return;
    const { start, end, title, location, calendarId } = current;
    setDraft(null);
    navigation.navigate('EventEdit', {
      draft: {
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        title: title.trim() || undefined,
        location: location.trim() || undefined,
        calendarId: calendarId || undefined,
      },
    });
  }, [navigation]);
  /** Save in the desktop panel: adds the event with its calendar's defaults; the toast offers Undo. */
  const saveDraft = () => {
    if (!activeDraft || !activeDraft.title.trim()) return;
    const { start, end, title, location, calendarId } = activeDraft;
    const event = buildNewEvent(
      { startDate: start.toISOString(), endDate: end.toISOString(), title: title.trim(), location: location.trim() || undefined, calendarId: calendarId || undefined },
      defaultCalendarId,
      calendarsById,
      notificationPrefs,
    );
    setDraft(null);
    saveEvent(event);
    showToast({ icon: 'check', message: `Added ${event.title} · ${format(start, 'EEE h:mm a')}`, actionLabel: 'Undo', onAction: () => deleteEvent(event.id) });
  };
  const draftColor = (activeDraft && calendarsById[activeDraft.calendarId]?.color) || colors.primary;
  const draftProps = useMemo<DraftProps | null>(
    () =>
      activeDraft
        ? {
            range: { start: activeDraft.start, end: activeDraft.end },
            color: draftColor,
            label: activeDraft.title.trim() || '(No title)',
            onChange: (r) => setDraft((d) => (d ? { ...d, ...r } : d)),
            onPress: desktop ? undefined : openDraftEditor,
          }
        : null,
    [activeDraft, draftColor, desktop, openDraftEditor],
  );

  // Read when a move or delete is carried out. As a dependency it would give every page new handlers,
  // and so a redraw, after each edit.
  const latestEvents = useRef(events);
  useLayoutEffect(() => {
    latestEvents.current = events;
  }, [events]);

  /**
   * Saves moves staged in selection mode (on Done, or when leaving the page). A one-off event just
   * moves. A moved occurrence of a repeating event is split off: the series skips that day and a
   * one-off copy is created at the new time; the whole series is moved from the event editor.
   * One Undo reverts everything.
   */
  const commitMoves = useCallback(
    (moves: PendingMove[]) => {
      const byId = new Map(latestEvents.current.map((e) => [e.id, e]));
      const originals = new Map<string, Event>();
      const changed = new Map<string, Event>();
      const created: Event[] = [];
      for (const { occurrence, delta } of moves) {
        const source = byId.get(occurrence.event.id);
        if (!source) continue;
        if (!originals.has(source.id)) originals.set(source.id, source);
        const startDate = shiftDate(occurrence.start, delta).toISOString();
        const endDate = shiftDate(occurrence.end, delta).toISOString();
        if (source.recurrenceRule) {
          const series = changed.get(source.id) ?? source;
          const skippedDates = [...new Set([...(series.skippedDates ?? []), occurrenceDayKey(source, occurrence.start)])].sort();
          changed.set(source.id, { ...series, skippedDates });
          created.push({ ...source, id: newId(), recurrenceRule: undefined, pauseWindows: [], skippedDates: [], startDate, endDate });
        } else {
          changed.set(source.id, { ...source, startDate, endDate });
        }
      }
      if (!changed.size) return;
      saveEvents([...changed.values(), ...created]);
      const n = moves.length;
      showToast({
        icon: 'check',
        message: `Moved ${n} event${n === 1 ? '' : 's'}${created.length ? ` · ${created.length} split from a series` : ''}`,
        actionLabel: 'Undo',
        onAction: () => {
          if (created.length) deleteEvents(created.map((e) => e.id));
          saveEvents([...originals.values()]);
        },
      });
    },
    [saveEvents, deleteEvents, showToast],
  );

  /**
   * Applies a bulk delete once every repeating event has an answer. "Only this" skips that day in the
   * series, "this and following" ends it the day before (or deletes it from its first day). One
   * Undo restores everything exactly as it was.
   */
  const applyDeletion = useCallback(
    (plain: Event[], repeating: RepeatItem[], choices: RepeatDeleteChoice[]) => {
      const originals: Event[] = [...plain];
      const deleteIds = plain.map((e) => e.id);
      const updates = new Map<string, Event>();
      let occurrencesRemoved = 0;
      let seriesEnded = 0;
      [...repeating.map((item, i) => ({ ...item, choice: choices[i] }))]
        .sort((a, b) => b.day.getTime() - a.day.getTime())
        .forEach(({ event: original, day, choice }) => {
        const event = updates.get(original.id) ?? original;
        if (!choice || choice === 'keep' || !event.recurrenceRule) return;
        originals.push(original);
        const firstDay = parseDayKey(occurrenceDayKey(event, parseTimestamp(event.startDate)));
        if (choice === 'all' || (choice === 'following' && day <= firstDay)) {
          deleteIds.push(event.id);
        } else if (choice === 'this') {
          const k = dayKey(day);
          updates.set(event.id, { ...event, skippedDates: [...new Set([...(event.skippedDates ?? []), k])].sort() });
          occurrencesRemoved++;
        } else {
          updates.set(event.id, { ...event, recurrenceRule: endRuleBefore(event.recurrenceRule, day) });
          seriesEnded++;
        }
      });
      if (!originals.length) return;
      if (deleteIds.length) deleteEvents(deleteIds);
      const updated = [...updates.values()].filter((e) => !deleteIds.includes(e.id));
      if (updated.length) saveEvents(updated);
      const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
      const parts = [
        deleteIds.length ? plural(deleteIds.length, 'event') : '',
        occurrencesRemoved ? plural(occurrencesRemoved, 'occurrence') : '',
        seriesEnded ? `${seriesEnded === 1 ? 'a series' : `${seriesEnded} series`} from the selected day on` : '',
      ].filter(Boolean);
      showToast({ icon: 'check', message: `Deleted ${parts.join(', ')}`, actionLabel: 'Undo', onAction: () => saveEvents([...new Map(originals.map((e) => [e.id, e])).values()]) });
    },
    [deleteEvents, saveEvents, showToast],
  );

  /** Bulk delete from the selection toolbar. Repeating events ask first, one sheet each. */
  const removeEvents = useCallback(
    (picked: SelectedOccurrence[]) => {
      const plain: Event[] = [];
      const repeating: RepeatItem[] = [];
      for (const p of picked) {
        const event = latestEvents.current.find((e) => e.id === p.eventId);
        if (!event) continue;
        if (event.recurrenceRule) repeating.push({ event, day: parseDayKey(occurrenceDayKey(event, p.occurrenceStart)) });
        else plain.push(event);
      }
      if (repeating.length) setRepeatQueue({ plain, repeating, choices: [] });
      else applyDeletion(plain, [], []);
    },
    [applyDeletion],
  );

  const answerRepeat = (choice: RepeatDeleteChoice) => {
    if (!repeatQueue) return;
    const choices = [...repeatQueue.choices, choice];
    if (choices.length < repeatQueue.repeating.length) {
      setRepeatQueue({ ...repeatQueue, choices });
      return;
    }
    setRepeatQueue(null);
    applyDeletion(repeatQueue.plain, repeatQueue.repeating, choices);
  };
  const currentRepeat = repeatQueue ? (repeatQueue.repeating[repeatQueue.choices.length] ?? null) : null;

  // Desktop keyboard shortcuts, active while the calendar is the screen on top and nothing else is open.
  const shortcut = useRef<(e: KeyboardEvent) => void>(() => undefined);
  const handleKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey || !navigation.isFocused()) return;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    if (viewMenuOpen || monthPickerOpen || activeDraft || repeatQueue || selectionActive) return;
    const key = e.key.toLowerCase();
    const go = (fn: () => void) => {
      e.preventDefault();
      fn();
    };
    if (key === 't') go(goToday);
    else if (key === 'arrowleft' || key === 'j' || key === 'p') go(() => step(-1));
    else if (key === 'arrowright' || key === 'k' || key === 'n') go(() => step(1));
    else if (key === 'd') go(() => changeMode('day'));
    else if (key === 'w') go(() => changeMode('week'));
    else if (key === 'm') go(() => changeMode('month'));
    else if (key === 's') go(() => changeMode('schedule'));
    else if (key === 'c') go(() => newEventAt(defaultStart()));
    else if (key === 'q') go(() => navigation.navigate('QuickAdd'));
    else if (key === '/' || key === 'f') go(() => navigation.navigate('HiddenEvents', { search: true }));
  };
  useLayoutEffect(() => {
    shortcut.current = handleKey;
  });
  useEffect(() => {
    if (!desktop) return;
    const onKey = (e: KeyboardEvent) => shortcut.current(e);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [desktop]);

  const jumpTo = (d: Date) => {
    pendingStep.current = 0;
    const target = startOfDay(d);
    if (target.getTime() === cursor.getTime()) return;
    setDirection(target < cursor ? -1 : 1);
    setCursor(target);
  };
  const weekEnd = addDays(range.start, 6);
  const desktopTitle =
    mode === 'day'
      ? format(shown, 'EEEE, MMMM d, yyyy')
      : mode === 'week'
        ? `${format(range.start, 'MMM d')} – ${format(weekEnd, range.start.getMonth() === weekEnd.getMonth() ? 'd, yyyy' : 'MMM d, yyyy')}`
        : format(shown, 'MMMM yyyy');

  const todayKey = dayKey(now);
  const renderPage = (view: PagedMode, page: Page) => {
    const active = page.offset === 0;
    const setRef = refForPage(`${view}:${page.slot}`);
    const onScrollY = active ? recordScrollY : undefined;
    if (view === 'month') {
      return <MonthView today={todayKey} month={page.cursor} occurrences={page.occurrences} onPressDay={openDay} />;
    }
    if (view === 'week') {
      return (
        <WeekView
          ref={setRef}
          today={todayKey}
          pageWidth={pageWidth}
          active={active}
          onScrollY={onScrollY}
          weekStart={page.range.start}
          occurrences={page.occurrences}
          onPressEvent={openEvent}
          onPressSlot={pressSlot}
          onPressDay={openDay}
          onToggleFold={toggleFold}
          draft={active && view === mode ? draftProps : null}
          onCommitMoves={commitMoves}
          onDeleteEvents={removeEvents}
          onSelectionModeChange={active ? setSelectionActive : undefined}
        />
      );
    }
    return (
      <DayView
        ref={setRef}
        today={todayKey}
        pageWidth={pageWidth}
        active={active}
        onScrollY={onScrollY}
        date={page.cursor}
        occurrences={page.occurrences}
        onPressEvent={openEvent}
        onPressSlot={pressSlot}
        onToggleFold={toggleFold}
        draft={active && view === mode ? draftProps : null}
        onCommitMoves={commitMoves}
        onDeleteEvents={removeEvents}
        onSelectionModeChange={active ? setSelectionActive : undefined}
      />
    );
  };

  return (
    <View style={[styles.container, desktop && styles.containerDesktop, { paddingTop: insets.top }]}>
      {desktop ? (
        <WebSidebar
          cursor={cursor}
          onSelectDay={jumpTo}
          onNewEvent={() => newEventAt(defaultStart())}
          onOpenSettings={() => navigation.navigate('Settings')}
          onOpenStamps={() => navigation.navigate('Templates')}
          onManageCalendars={() => navigation.navigate('Calendars')}
        />
      ) : null}
      <View style={styles.main}>
      {desktop ? (
        <View style={styles.toolbar}>
          <View style={styles.toolbarLeft}>
          <Pressable
            onPress={goToday}
            disabled={showingToday}
            style={({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [styles.todayButton, hovered && !showingToday && styles.todayButtonHover]}
            accessibilityLabel="Go to today"
          >
            <Text style={[styles.todayButtonText, showingToday && styles.todayTextOn]}>Today</Text>
          </Pressable>
          <View style={styles.toolbarNav}>
            <IconButton icon="chevron-left" onPress={() => step(-1)} accessibilityLabel="Previous" />
            <IconButton icon="chevron-right" onPress={() => step(1)} accessibilityLabel="Next" />
          </View>
          <Pressable ref={monthTitleRef} onPress={openMonthPicker} accessibilityLabel={`${desktopTitle}. Choose a month`} style={styles.toolbarTitleButton}>
            <Text style={styles.toolbarTitle} numberOfLines={1}>
              {desktopTitle}
            </Text>
            <Icon name="chevron-down" size={18} color={colors.textFaint} strokeWidth={2.5} />
          </Pressable>
          </View>
          <View style={styles.toolbarRight}>
          <InboxButton onPress={() => navigation.navigate('Inbox')} />
          <IconButton icon="search" onPress={() => navigation.navigate('HiddenEvents', { search: true })} accessibilityLabel="Search events (/)" />
          <Pressable
            onPress={() => navigation.navigate('QuickAdd')}
            style={({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [styles.quickAdd, hovered && styles.quickAddHover]}
            accessibilityLabel="Quick add with natural language"
          >
            <Icon name="zap" size={16} color={colors.primary} />
            <Text style={styles.quickAddText} numberOfLines={1}>
              Quick add…
            </Text>
            <Text style={styles.quickAddKey}>Q</Text>
          </Pressable>
          <View style={styles.viewSwitch}>
            <Segmented<ViewMode> options={[...VIEW_OPTIONS].reverse().map((o) => ({ value: o.value, label: o.label }))} value={mode} onChange={changeMode} />
          </View>
          </View>
        </View>
      ) : (
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Pressable onPress={() => setMonthPickerOpen(true)} style={styles.eyebrowButton} accessibilityLabel="Choose a month">
            <Text style={styles.eyebrow} numberOfLines={1}>
              {eyebrow}
            </Text>
          </Pressable>
          <View style={styles.headerActions}>
            <View style={styles.navPill}>
              <Pressable
                onPress={() => step(-1)}
                hitSlop={6}
                style={({ pressed }) => [styles.navArrow, pressed && styles.navPressed]}
                accessibilityLabel="Previous"
              >
                <Icon name="chevron-left" size={18} />
              </Pressable>
              <Pressable
                onPress={goToday}
                disabled={showingToday}
                hitSlop={4}
                style={({ pressed }) => [styles.todayPill, pressed && !showingToday && styles.navPressed]}
                accessibilityLabel={showingToday ? positionLabel : `${positionLabel}. Go to today`}
              >
                <Text style={[styles.todayText, showingToday && styles.todayTextOn]} numberOfLines={1}>
                  {positionLabel}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => step(1)}
                hitSlop={6}
                style={({ pressed }) => [styles.navArrow, pressed && styles.navPressed]}
                accessibilityLabel="Next"
              >
                <Icon name="chevron-right" size={18} />
              </Pressable>
            </View>
            <InboxButton onPress={() => navigation.navigate('Inbox')} />
            <IconButton icon="search" onPress={() => navigation.navigate('HiddenEvents', { search: true })} accessibilityLabel="Search events" />
            <IconButton icon="settings" onPress={() => navigation.navigate('Settings')} accessibilityLabel="Settings" />
          </View>
        </View>
        <View style={styles.titleRow}>
          <Pressable
            onPress={() => setMonthPickerOpen(true)}
            style={({ pressed }) => [styles.titleButton, pressed && styles.titlePressed]}
            accessibilityLabel={`${title}. Choose a month`}
          >
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>
              {title}
            </Text>
            <Icon name="chevron-down" size={22} color={colors.textFaint} strokeWidth={2.5} />
          </Pressable>
          <PressableScale
            style={styles.viewButton}
            scaleTo={0.94}
            hitSlop={8}
            onPress={() => setViewMenuOpen(true)}
            accessibilityLabel={`${viewOption.label} view${hiddenCount ? `, ${hiddenCount} hidden` : ''}. Change view and calendars`}
          >
            <Icon name={viewOption.icon} size={17} />
            <Text style={styles.viewButtonText}>{viewOption.label}</Text>
            {hiddenCount ? <View style={styles.hiddenDot} /> : null}
          </PressableScale>
        </View>
      </View>
      )}

      <Animated.View style={[styles.body, desktop && styles.bodyDesktop, bodyMotion]} {...swipeResponder.panHandlers}>
        <View style={styles.flex} onLayout={(e) => setPageWidth(e.nativeEvent.layout.width)}>
          {/* The same tree before and after the width is known, so the first page isn't mounted twice. */}
          {layers.map((layer) => (
            <Activity key={layer.view} mode={layer.view === mode ? 'visible' : 'hidden'}>
              <ViewLayer view={layer.view} visible={layer.view === mode} rest={rest} pages={layer.pages} pan={pan} width={pageWidth} renderPage={renderPage} />
            </Activity>
          ))}
          {mode === 'schedule' ? (
            <ScheduleView start={cursor} getOccurrences={viewOccurrences} onPressEvent={openEvent} onPressDay={openDay} onToggleFold={toggleFold} />
          ) : null}
        </View>
      </Animated.View>

      {activeDraft && !desktop ? (
        <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 12 }]}>
          <View style={[styles.draftBar, shadow]}>
            <View style={styles.draftTop}>
              <View style={styles.flex}>
                <Text style={styles.draftDay}>{format(activeDraft.start, 'EEEE, MMM d')}</Text>
                <Text style={styles.draftTime}>
                  {formatTime(activeDraft.start)} – {formatTime(activeDraft.end)} · {formatDuration(differenceInMinutes(activeDraft.end, activeDraft.start))}
                </Text>
              </View>
              <Button small variant="ghost" title="Cancel" onPress={closeDraft} />
              <Button small title="Done" onPress={openDraftEditor} />
            </View>
            {templates.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stampChips}>
                {templates.map((t) => {
                  const color = t.color ?? calendarsById[t.calendarId]?.color ?? colors.primary;
                  return (
                    <Pressable
                      key={t.id}
                      style={({ pressed }) => [styles.stampChip, pressed && { backgroundColor: colors.surfaceAlt }]}
                      onPress={() => {
                        closeDraft();
                        dropStamp(t, activeDraft.start);
                      }}
                      onLongPress={() => void confirmDeleteStamp(t, deleteTemplate)}
                      delayLongPress={400}
                      accessibilityLabel={`Add ${t.name} here`}
                      accessibilityHint="Long-press to delete this stamp"
                    >
                      <EventGlyph value={t.emoji} fallback="event" size={15} color={deepText(color)} />
                      <Text style={styles.stampChipText} numberOfLines={1}>
                        {t.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
          </View>
        </View>
      ) : null}
      {!selectionActive && !desktop && !activeDraft ? (
        <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 12 }]}>
          <View style={[styles.dock, shadow]}>
            <PressableScale
              containerStyle={styles.flex}
              style={styles.nlInput}
              scaleTo={0.98}
              onPress={() => navigation.navigate('QuickAdd')}
              accessibilityLabel="Quick add with natural language"
            >
              <Icon name="zap" size={18} color={colors.primary} />
              <Text style={styles.nlPlaceholder} numberOfLines={1}>
                “Lunch with John Fri 1pm at Cafe X”
              </Text>
            </PressableScale>
            <PressableScale
              style={styles.roundButton}
              scaleTo={0.9}
              onPress={() => navigation.navigate('Stamp', { start: defaultStart().toISOString() })}
              accessibilityLabel="Add from a stamp"
            >
              <Icon name="stamp" size={20} color={colors.onDock} />
            </PressableScale>
            <PressableScale
              style={styles.fab}
              scaleTo={0.9}
              onPress={() => newEventAt(defaultStart())}
              accessibilityLabel="New event"
            >
              <Icon name="plus" size={24} color={colors.onPrimary} strokeWidth={2.5} />
            </PressableScale>
          </View>
        </View>
      ) : null}
      </View>

      <RepeatDeleteSheet
        item={currentRepeat}
        color={currentRepeat ? getEffectiveColor(currentRepeat.event) : colors.primary}
        position={(repeatQueue?.choices.length ?? 0) + 1}
        total={repeatQueue?.repeating.length ?? 0}
        onChoose={answerRepeat}
        onCancel={() => setRepeatQueue(null)}
      />

      <ViewMenu
        visible={viewMenuOpen}
        onClose={() => setViewMenuOpen(false)}
        mode={mode}
        onChangeMode={changeMode}
        onManageCalendars={() => navigation.navigate('Calendars')}
      />

      <MonthYearSheet visible={monthPickerOpen} onClose={() => setMonthPickerOpen(false)} value={cursor} onSelect={jumpToMonth} anchor={monthAnchor} />

      {activeDraft && desktop ? (
        <QuickCreatePanel
          start={activeDraft.start}
          end={activeDraft.end}
          values={activeDraft}
          calendars={calendars}
          anchor={activeDraft.anchor}
          onChange={(patch) => setDraft((d) => (d ? { ...d, ...patch } : d))}
          onSave={saveDraft}
          onMoreOptions={openDraftEditor}
          onClose={closeDraft}
        />
      ) : null}
    </View>
  );
}

/** On a desktop browser the phone layout is kept to a sensible width instead of stretching edge to edge. */
const isWeb = Platform.OS === 'web';

const useStyles = createStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.bg },
  containerDesktop: { flexDirection: 'row' },
  main: { flex: 1, minWidth: 0 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: 12, minHeight: 68 },
  toolbarLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexGrow: 1, flexShrink: 1, flexBasis: 420 },
  toolbarRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  toolbarNav: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  toolbarTitleButton: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 200 },
  toolbarTitle: { flexShrink: 1, fontFamily: fonts.displayBold, fontSize: 26, color: colors.text, letterSpacing: -0.6 },
  todayButton: { height: 36, paddingHorizontal: 16, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  todayButtonHover: { backgroundColor: colors.surfaceAlt },
  todayButtonText: { fontSize: 14, fontWeight: '700', color: colors.text },
  quickAdd: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, width: 200, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  quickAddHover: { backgroundColor: colors.surfaceAlt },
  quickAddText: { flex: 1, fontSize: 14, color: colors.textMuted },
  quickAddKey: { fontSize: 11, fontWeight: '700', color: colors.textFaint },
  viewSwitch: { width: 290 },
  bodyDesktop: { borderRadius: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0, borderWidth: 0, borderTopWidth: StyleSheet.hairlineWidth, borderLeftWidth: StyleSheet.hairlineWidth, marginBottom: 0 },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.md, paddingBottom: spacing.md },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: -spacing.md },
  eyebrowButton: { flexShrink: 1 },
  eyebrow: { flexShrink: 1, fontFamily: fonts.displayItalic, fontSize: 17, color: colors.primary },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  titleButton: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  titlePressed: { opacity: 0.7 },
  viewButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  viewButtonText: { fontSize: 14, fontWeight: '700', color: colors.text },
  hiddenDot: { position: 'absolute', top: 2, right: 4, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary, borderWidth: 2, borderColor: colors.bg },
  title: { flexShrink: 1, fontFamily: fonts.displayBold, fontSize: 42, lineHeight: 50, color: colors.text, letterSpacing: -1.2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navPill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 2,
  },
  navArrow: { width: 32, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  navPressed: { backgroundColor: colors.surfaceAlt, opacity: 0.8 },
  todayPill: { height: 32, borderRadius: 16, justifyContent: 'center', paddingHorizontal: 2 },
  todayText: { fontSize: 13, fontWeight: '700', color: colors.primary, paddingHorizontal: 4, maxWidth: 120 },
  todayTextOn: { color: colors.textFaint },
  body: {
    flex: 1,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    borderColor: colors.border,
  },
  bottomBar: { paddingHorizontal: spacing.md, paddingTop: 10, backgroundColor: colors.surface },
  dock: {
    ...(isWeb && { width: '100%', maxWidth: 560, alignSelf: 'center' }),
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.dock,
  },
  flex: { flex: 1 },
  nlInput: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 46,
  },
  nlPlaceholder: { flex: 1, color: colors.onDockMuted, fontSize: 14, fontFamily: fonts.displayItalic },
  roundButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.dockButton,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fab: { width: 50, height: 50, borderRadius: 25, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  draftBar: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  draftTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  draftDay: { fontSize: 18, fontFamily: fonts.display, color: colors.text },
  draftTime: { fontSize: 13, fontWeight: '700', color: colors.primary, marginTop: 1 },
  stampChips: { gap: 6 },
  stampChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  stampChipText: { fontSize: 13, fontWeight: '600', color: colors.text, maxWidth: 140 },
}));
