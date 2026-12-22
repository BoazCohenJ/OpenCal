import { addDays, differenceInCalendarDays, startOfDay } from 'date-fns';
import type { Calendar } from '../models/Calendar';
import type { ColorRule } from '../models/ColorRule';
import type { Event } from '../models/Event';
import type { PauseWindow } from '../models/PauseWindow';
import { DEFAULT_EVENT_COLOR } from '../utils/color';
import { dayKey, deviceTimeZone, parseTimestamp } from '../utils/dates';
import { compileRuleAt, repeatsEndBy, ruleBetween, type RepeatRule } from '../utils/recurrence';
import { wallDayKey } from '../utils/timeZones';
import { eventClock, type EventClock } from './eventTimes';

export interface Occurrence {
  /** Unique per occurrence: `${eventId}@${startMs}` */
  key: string;
  event: Event;
  start: Date;
  end: Date;
  color: string;
}

export const isDayInPauseWindows = (key: string, windows: PauseWindow[]): boolean =>
  windows.some((w) => key >= w.startDate && key <= w.endDate);

export const isDateInPauseWindows = (date: Date, windows: PauseWindow[]): boolean => isDayInPauseWindows(dayKey(date), windows);

export const NO_COLOR_RULES: ColorRule[] = [];

const lowerRulesCache = new WeakMap<ColorRule[], { keyword: string; rule: ColorRule }[]>();

function preparedRules(rules: ColorRule[]): { keyword: string; rule: ColorRule }[] {
  let list = lowerRulesCache.get(rules);
  if (!list) {
    list = [];
    for (const rule of rules) {
      if (rule.keyword) list.push({ keyword: rule.keyword.toLowerCase(), rule });
    }
    lowerRulesCache.set(rules, list);
  }
  return list;
}

/** The first rule whose keyword is in the title, if any. */
export function matchColorRule(title: string, rules: ColorRule[]): ColorRule | undefined {
  if (!rules.length) return undefined;
  const list = preparedRules(rules);
  if (!list.length) return undefined;
  const t = title.toLowerCase();
  for (let i = 0; i < list.length; i++) {
    if (t.includes(list[i]!.keyword)) return list[i]!.rule;
  }
  return undefined;
}

/** An event's own color, else the first matching keyword rule, else its calendar's color. */
export const getEffectiveColor = (event: Event, calendar?: Calendar, rules: ColorRule[] = NO_COLOR_RULES): string =>
  event.color || matchColorRule(event.title, rules)?.color || calendar?.color || DEFAULT_EVENT_COLOR;

function overlaps(start: Date, end: Date, rangeStart: Date, rangeEnd: Date): boolean {
  return overlapsMs(start.getTime(), end.getTime(), rangeStart.getTime(), rangeEnd.getTime());
}

/** Everything about an event that doesn't depend on the range asked for, worked out once. */
interface Prepared {
  /** The calendar it was prepared against. Another one changes the color and maybe the pauses, not the rule. */
  calendar: Calendar | undefined;
  /** The phone's zone it was prepared in; a change means preparing again. */
  zone: string | null;
  /**
   * The keyword rules `color` was worked out with. Only the color depends on them, so different
   * rules (or another copy of the same empty list) recolor the event but keep its repeats.
   */
  rules: ColorRule[];
  start: number;
  end: number;
  duration: number;
  allDaySpanDays: number;
  color: string;
  clock: EventClock;
  /** Built when a range first needs it (undefined until then); null when the event doesn't repeat. */
  rule: RepeatRule | null | undefined;
  /** Nothing of a repeating event is left at or after this moment (Infinity: unknown). */
  over: number;
  pauses: PauseWindow[];
  skipped: Set<string>;
  /** Start instants (ms) of the repeats whose date on the event's clock falls in each period (see periodOf), filled on demand. */
  periods: Map<number, number[]>;
  /**
   * Occurrences already handed out, by start. The same one is given again while nothing about it
   * changed, so views can tell an untouched event by identity and skip drawing it. Never mutate one.
   */
  made: Map<number, Occurrence>;
}

interface Times {
  zone: string | null;
  start: number;
  end: number;
}

const timesCache = new WeakMap<Event, Times>();

/** The event's stored start and end in ms, kept so re-indexing after an edit doesn't parse them all again. */
function timesOf(event: Event, zone: string | null): Times {
  let t = timesCache.get(event);
  // Floating times read differently in another zone.
  if (!t || t.zone !== zone) {
    t = { zone, start: parseTimestamp(event.startDate).getTime(), end: parseTimestamp(event.endDate).getTime() };
    timesCache.set(event, t);
  }
  return t;
}

// Keyed by the event object itself: stored events are replaced, never mutated, when they change.
const prepared = new WeakMap<Event, Prepared>();

function prepare(event: Event, calendar: Calendar | undefined, zone: string | null, rules: ColorRule[]): Prepared | null {
  const cached = prepared.get(event);
  if (cached && cached.zone === zone) {
    if (cached.calendar !== calendar || cached.rules !== rules) {
      if (!samePauses(cached.calendar?.pauseWindows, calendar?.pauseWindows)) {
        cached.pauses = [...event.pauseWindows, ...(calendar?.pauseWindows ?? [])];
        cached.periods.clear();
      }
      cached.calendar = calendar;
      cached.rules = rules;
      const color = getEffectiveColor(event, calendar, rules);
      if (color !== cached.color) {
        cached.color = color;
        cached.made.clear();
      }
    }
    return cached;
  }
  const { start, end } = timesOf(event, zone);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  const duration = Math.max(0, end - start);
  const p: Prepared = {
    calendar,
    rules,
    zone,
    start,
    end,
    duration,
    allDaySpanDays: event.isAllDay ? differenceInCalendarDays(new Date(end), new Date(start)) : 0,
    color: getEffectiveColor(event, calendar, rules),
    clock: eventClock(event),
    rule: event.recurrenceRule ? undefined : null,
    // Never before the event's own end: a rule that turns out invalid leaves a one-off. A day on
    // top of the duration covers all-day repeats, which run to the end of their last day.
    over: event.recurrenceRule ? Math.max(start, end, repeatsEndBy(event.recurrenceRule)) + duration + 2 * 86400000 : Infinity,
    pauses: [...event.pauseWindows, ...(calendar?.pauseWindows ?? [])],
    skipped: new Set(event.skippedDates ?? []),
    periods: new Map(),
    made: new Map(),
  };
  prepared.set(event, p);
  return p;
}

function samePauses(a: PauseWindow[] = [], b: PauseWindow[] = []): boolean {
  return a === b || (a.length === b.length && a.every((w, i) => w.startDate === b[i]!.startDate && w.endDate === b[i]!.endDate));
}

/**
 * How much of a series is worked out at a time: a quarter for plain rules, so drawing one page
 * doesn't cost a year of every series; a year for the rest, where each look into the rule is what's slow.
 */
const monthsAtOnce = (rule: RepeatRule): number => ('daily' in rule ? 3 : 12);
/** Counted from 2000, since Date.UTC reads years below 100 as 19xx. */
const periodStart = (period: number, months: number): number => Date.UTC(2000, period * months - 2000 * 12, 1);
const periodOf = (wall: Date, months: number): number => Math.floor((wall.getUTCFullYear() * 12 + wall.getUTCMonth()) / months);

/** Repeats starting in a period on the event's clock, minus paused and skipped days (ascending). */
function repeatsIn(p: Prepared, rule: RepeatRule, period: number, months: number): number[] {
  let list = p.periods.get(period);
  if (!list) {
    const walls = ruleBetween(rule, new Date(periodStart(period, months)), new Date(periodStart(period + 1, months) - 1));
    const all = !p.skipped.size && !p.pauses.length;
    list = [];
    for (const wall of walls) {
      const k = all ? '' : wallDayKey(wall);
      if (all || (!p.skipped.has(k) && !isDayInPauseWindows(k, p.pauses))) list.push(p.clock.fromWall(wall).getTime());
    }
    p.periods.set(period, list);
  }
  return list;
}

const overlapsMs = (start: number, end: number, rangeStart: number, rangeEnd: number): boolean =>
  end <= start ? start >= rangeStart && start < rangeEnd : start < rangeEnd && end > rangeStart;

function allDayEnd(s: number, spanDays: number): Date {
  const d = new Date(s);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + spanDays, 23, 59, 59, 999);
}

function occurrenceAt(event: Event, p: Prepared, start: number): Occurrence {
  let o = p.made.get(start);
  if (!o) {
    o = {
      key: `${event.id}@${start}`,
      event,
      start: new Date(start),
      end: event.isAllDay ? allDayEnd(start, p.allDaySpanDays) : new Date(start + p.duration),
      color: p.color,
    };
    p.made.set(start, o);
  }
  return o;
}

/** First index in ascending `list` with `list[i] >= target`. */
function lowerBound(list: number[], target: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]! < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Expands an event into concrete occurrences overlapping [rangeStart, rangeEnd).
 * Repeats are worked out on the event's own clock (its time zone for fixed events, see eventClock).
 * An occurrence of a recurring event is skipped when its date (on that clock) falls in either
 * the event's own pause windows or its calendar's pause windows, or is one of its skipped dates.
 * Parsed dates, the rule and the repeats of each period are cached per event object.
 */
export function expandEvent(
  event: Event,
  calendar: Calendar | undefined,
  rangeStart: Date,
  rangeEnd: Date,
  rules: ColorRule[] = NO_COLOR_RULES,
): Occurrence[] {
  const out: Occurrence[] = [];
  expandPreparedInto(event, calendar, rangeStart.getTime(), rangeEnd.getTime(), deviceTimeZone(), rules, out);
  return out;
}

function expandPreparedInto(
  event: Event,
  calendar: Calendar | undefined,
  rs: number,
  re: number,
  zone: string | null,
  rules: ColorRule[],
  out: Occurrence[],
): void {
  const p = prepare(event, calendar, zone, rules);
  if (!p) return;
  if (p.rule === undefined) {
    // Most repeating events in an old calendar are over (or not started yet): no need for their rule.
    if (re <= p.start || rs >= p.over) return;
    p.rule = compileRuleAt(event.recurrenceRule!, p.clock.toWall(new Date(p.start)));
  }
  if (!p.rule) {
    if (overlapsMs(p.start, p.end, rs, re)) out.push(occurrenceAt(event, p, p.start));
    return;
  }
  // Nothing repeats before the first occurrence, or after the last.
  if (re <= p.start || rs >= p.over) return;

  const isAllDay = event.isAllDay;
  // Allow a 2-hour DST margin on all-day span width when pruning by start time.
  const maxSpan = isAllDay ? (p.allDaySpanDays + 1) * 86400000 + 7200000 : p.duration;
  const minStart = rs - maxSpan;
  const months = monthsAtOnce(p.rule);
  const first = periodOf(p.clock.toWall(new Date(Math.max(minStart, p.start))), months);
  const last = periodOf(p.clock.toWall(new Date(re)), months);

  for (let period = first; period <= last; period++) {
    const list = repeatsIn(p, p.rule, period, months);
    for (let i = lowerBound(list, minStart); i < list.length; i++) {
      const s = list[i]!;
      if (s >= re) break;
      if (isAllDay) {
        const o = occurrenceAt(event, p, s);
        if (overlapsMs(s, o.end.getTime(), rs, re)) out.push(o);
      } else if (overlapsMs(s, s + p.duration, rs, re)) {
        out.push(occurrenceAt(event, p, s));
      }
    }
  }
}

interface OneOffEntry {
  event: Event;
  start: number;
  end: number;
}

interface EventIndex {
  zone: string | null;
  recurring: Event[];
  oneOffs: OneOffEntry[];
  /** Monotonic prefix max of `Math.max(end, start + 1)` over `oneOffs` for O(log N) range pruning. */
  prefixMaxEnd: number[];
}

const eventIndexCache = new WeakMap<Event[], EventIndex>();

function getEventIndex(events: Event[], zone: string | null): EventIndex {
  const cached = eventIndexCache.get(events);
  if (cached && cached.zone === zone) return cached;
  const recurring: Event[] = [];
  const oneOffs: OneOffEntry[] = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    if (e.recurrenceRule) {
      recurring.push(e);
    } else {
      const { start, end } = timesOf(e, zone);
      if (!Number.isNaN(start) && !Number.isNaN(end)) oneOffs.push({ event: e, start, end });
    }
  }
  oneOffs.sort((a, b) => a.start - b.start);
  const prefixMaxEnd = new Array<number>(oneOffs.length);
  let maxEnd = -Infinity;
  for (let i = 0; i < oneOffs.length; i++) {
    const item = oneOffs[i]!;
    const effectiveEnd = item.end > item.start ? item.end : item.start + 1;
    if (effectiveEnd > maxEnd) maxEnd = effectiveEnd;
    prefixMaxEnd[i] = maxEnd;
  }
  const index: EventIndex = { zone, recurring, oneOffs, prefixMaxEnd };
  eventIndexCache.set(events, index);
  return index;
}

export function expandEvents(
  events: Event[],
  calendarsById: Record<string, Calendar>,
  rangeStart: Date,
  rangeEnd: Date,
  rules: ColorRule[] = NO_COLOR_RULES,
): Occurrence[] {
  const out: Occurrence[] = [];
  const rs = rangeStart.getTime();
  const re = rangeEnd.getTime();
  const zone = deviceTimeZone();
  const { recurring, oneOffs, prefixMaxEnd } = getEventIndex(events, zone);

  // One-offs: binary search the first event whose prefixMaxEnd > rs, stop as soon as start >= re.
  let lo = 0;
  let hi = oneOffs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (prefixMaxEnd[mid]! <= rs) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < oneOffs.length; i++) {
    const item = oneOffs[i]!;
    if (item.start >= re) break;
    if (overlapsMs(item.start, item.end, rs, re)) {
      expandPreparedInto(item.event, calendarsById[item.event.calendarId], rs, re, zone, rules, out);
    }
  }

  for (let i = 0; i < recurring.length; i++) {
    const e = recurring[i]!;
    expandPreparedInto(e, calendarsById[e.calendarId], rs, re, zone, rules, out);
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime());
}

/** Whether two lists hold the very same occurrences in the same order (see Prepared.made). */
export const sameOccurrences = (a: Occurrence[], b: Occurrence[]): boolean =>
  a === b || (a.length === b.length && a.every((o, i) => o === b[i]));

export function occurrencesForDay(occs: Occurrence[], day: Date): Occurrence[] {
  const s = startOfDay(day);
  const e = addDays(s, 1);
  return occs.filter((o) => overlaps(o.start, o.end, s, e));
}

/**
 * `occurrencesForDay` for `count` consecutive days from `from` at once: one list per day, each in
 * the order of `occs`. Goes through the occurrences once instead of once per day.
 */
export function occurrencesByDay(occs: Occurrence[], from: Date, count: number): Occurrence[][] {
  const first = startOfDay(from);
  const bounds = Array.from({ length: count + 1 }, (_, i) => addDays(first, i).getTime());
  const lists: Occurrence[][] = Array.from({ length: count }, () => []);
  for (const o of occs) {
    const s = o.start.getTime();
    const e = o.end.getTime();
    // First day that ends after the start, then every day it still overlaps.
    let lo = 0;
    let hi = count;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bounds[mid + 1]! <= s) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < count && bounds[i]! < Math.max(e, s + 1); i++) {
      if (overlapsMs(s, e, bounds[i]!, bounds[i + 1]!)) lists[i]!.push(o);
    }
  }
  return lists;
}

/** Next occurrence at or after `from` (searches up to 5 years ahead). */
export function nextOccurrence(event: Event, calendar: Calendar | undefined, from: Date): Occurrence | null {
  // Only repeats are worth looking for in steps; a one-off is either ahead or it isn't.
  for (const days of event.recurrenceRule ? [31, 366, 366 * 5] : [366 * 5]) {
    const occs = expandEvent(event, calendar, from, addDays(from, days));
    if (occs.length) return occs[0] ?? null;
  }
  return null;
}

export function isPausedOn(event: Event, calendar: Calendar | undefined, date: Date): boolean {
  if (!event.recurrenceRule) return false;
  return isDateInPauseWindows(date, [...event.pauseWindows, ...(calendar?.pauseWindows ?? [])]);
}
