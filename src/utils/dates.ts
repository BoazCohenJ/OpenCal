import { differenceInCalendarDays, differenceInCalendarMonths, differenceInCalendarWeeks, differenceInCalendarYears, format, isSameDay, isSameYear, startOfDay } from 'date-fns';
import type { PauseWindow } from '../models/PauseWindow';

export const WEEK_STARTS_ON = 0 as const;

const pad2 = (n: number): string => (n < 10 ? `0${n}` : `${n}`);
const year4 = (y: number): string => String(y).padStart(4, '0');

// Built by hand rather than with date-fns format: dayKey runs for every occurrence on every render
// (isMultiDay alone calls it twice), and format was the largest cost in drawing the views.
export const dayKey = (d: Date): string => `${year4(d.getFullYear())}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export const parseDayKey = (key: string): Date => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};

/**
 * Wall-clock timestamp with no zone, e.g. `2026-10-05T09:30:00.000`. `new Date()` reads it as local
 * time wherever the phone is, which is how floating and all-day events are stored.
 */
export const toFloatingISO = (d: Date): string =>
  `${dayKey(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;

/** The number written in `s[from, to)`, or -1 if that isn't all digits. */
function digits(s: string, from: number, to: number): number {
  let n = 0;
  for (let i = from; i < to; i++) {
    const c = s.charCodeAt(i) - 48;
    if (c < 0 || c > 9) return -1;
    n = n * 10 + c;
  }
  return n;
}

/**
 * Parses a stored event timestamp. Zone-less ones (toFloatingISO) are read as local time by hand
 * rather than trusting each JS engine's `Date` parsing of them; anything else goes to `new Date`.
 */
export function parseTimestamp(s: string): Date {
  // The two forms the app itself writes, `yyyy-MM-ddTHH:mm:ss.SSS` with or without a Z, read by
  // position: every event's times are parsed at launch, and the pattern below costs far more.
  const utc = s.length === 24 && s.charCodeAt(23) === 90;
  if ((utc || s.length === 23) && s.charCodeAt(4) === 45 && s.charCodeAt(7) === 45 && s.charCodeAt(10) === 84 && s.charCodeAt(13) === 58 && s.charCodeAt(16) === 58 && s.charCodeAt(19) === 46) {
    const y = digits(s, 0, 4);
    const mo = digits(s, 5, 7);
    const d = digits(s, 8, 10);
    const h = digits(s, 11, 13);
    const mi = digits(s, 14, 16);
    const sec = digits(s, 17, 19);
    const ms = digits(s, 20, 23);
    // Anything out of range goes the long way, so odd values read exactly as they always have.
    if (y >= 100 && mo >= 1 && mo <= 12 && d >= 1 && d <= (mo === 2 ? 28 : 30) && h <= 23 && mi <= 59 && sec <= 59 && h >= 0 && mi >= 0 && sec >= 0 && ms >= 0) {
      return utc ? new Date(Date.UTC(y, mo - 1, d, h, mi, sec, ms)) : new Date(y, mo - 1, d, h, mi, sec, ms);
    }
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(s.trim());
  if (!m) return new Date(s);
  const [y, mo, d, h, mi] = m.slice(1, 6).map(Number) as [number, number, number, number, number];
  return new Date(y, mo - 1, d, h, mi, Number(m[6] ?? 0), Number((m[7] ?? '0').padEnd(3, '0')));
}

/** True for a timestamp stored without a zone (see toFloatingISO). */
export const isFloatingISO = (s: string): boolean => !/(Z|[+-]\d{2}:?\d{2})$/i.test(s.trim());

let zoneCache: { zone: string | null; at: number } | null = null;

/**
 * The phone's IANA time zone, e.g. `Asia/Jerusalem`, or null if it can't be read. Reading it builds
 * an Intl formatter, which is slow and this runs for every event on every render, so it's re-read
 * at most once a second (the zone only changes when the phone moves or the user changes it).
 */
export function deviceTimeZone(): string | null {
  const now = Date.now();
  if (zoneCache && now - zoneCache.at < 1000) return zoneCache.zone;
  let zone: string | null;
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    zone = null;
  }
  zoneCache = { zone, at: now };
  return zone;
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const FULL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

export function formatTime(d: Date): string {
  const h24 = d.getHours();
  const h12 = h24 % 12 || 12;
  const m = d.getMinutes();
  const suffix = h24 < 12 ? 'AM' : 'PM';
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${pad2(m)} ${suffix}`;
}
export const formatDate = (d: Date): string => `${SHORT_DAYS[d.getDay()]}, ${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}`;
export const formatWeekdayShort = (d: Date): string => SHORT_DAYS[d.getDay()]!;
export const formatWeekdayFull = (d: Date): string => FULL_DAYS[d.getDay()]!;
export const formatMonthYear = (d: Date): string => `${FULL_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
export const formatFullDay = (d: Date): string => `${FULL_DAYS[d.getDay()]}, ${FULL_MONTHS[d.getMonth()]} ${d.getDate()}`;

export function formatRange(start: Date, end: Date, isAllDay: boolean): string {
  if (isAllDay) {
    return isSameDay(start, end)
      ? `${formatDate(start)} · All day`
      : `${formatDate(start)} – ${formatDate(end)} · All day`;
  }
  const sameDay = isSameDay(start, end);
  if (sameDay && start.getTime() === end.getTime()) return `${formatDate(start)} · ${formatTime(start)}`;
  if (sameDay) return `${formatDate(start)} · ${formatTime(start)} – ${formatTime(end)}`;
  return `${formatDate(start)} ${formatTime(start)} – ${formatDate(end)} ${formatTime(end)}`;
}

export function formatPauseWindow(w: PauseWindow): string {
  const s = parseDayKey(w.startDate);
  const e = parseDayKey(w.endDate);
  if (w.startDate === w.endDate) return format(s, 'MMM d, yyyy');
  return isSameYear(s, e)
    ? `${format(s, 'MMM d')} – ${format(e, 'MMM d, yyyy')}`
    : `${format(s, 'MMM d, yyyy')} – ${format(e, 'MMM d, yyyy')}`;
}

export function nextRoundedHour(from: Date = new Date()): Date {
  const d = new Date(from);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}

export const minutesSinceMidnight = (d: Date): number => d.getHours() * 60 + d.getMinutes();

export const atMinutes = (day: Date, minutes: number): Date => {
  const date = startOfDay(day);
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return date;
};

/** True when the range covers more than one calendar day (an end exactly at midnight does not count). */
export function isMultiDay(start: Date, end: Date): boolean {
  const endMs = end.getTime();
  const startMs = start.getTime();
  if (endMs <= startMs) return false;
  const last = new Date(endMs - 1);
  return (
    start.getDate() !== last.getDate() ||
    start.getMonth() !== last.getMonth() ||
    start.getFullYear() !== last.getFullYear()
  );
}

const ago = (n: number, unit: string) => {
  const abs = Math.abs(n);
  const u = `${abs} ${unit}${abs === 1 ? '' : 's'}`;
  return n > 0 ? `In ${u}` : `${u} ago`;
};

/**
 * Where `cursor` sits relative to today at the granularity of the current view:
 * "Today", "Tomorrow", "In 3 days", "Last week", "In 2 months"…
 */
export function relativeLabel(mode: 'day' | 'week' | 'month' | 'schedule', cursor: Date, now = new Date()): string {
  if (mode === 'week') {
    const n = differenceInCalendarWeeks(cursor, now, { weekStartsOn: WEEK_STARTS_ON });
    if (n === 0) return 'This week';
    if (n === 1) return 'Next week';
    if (n === -1) return 'Last week';
    return Math.abs(n) < 9 ? ago(n, 'week') : ago(differenceInCalendarMonths(cursor, now), 'month');
  }
  if (mode === 'month') {
    const n = differenceInCalendarMonths(cursor, now);
    if (n === 0) return 'This month';
    if (n === 1) return 'Next month';
    if (n === -1) return 'Last month';
    return Math.abs(n) < 24 ? ago(n, 'month') : ago(differenceInCalendarYears(cursor, now), 'year');
  }
  const n = differenceInCalendarDays(cursor, now);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (Math.abs(n) < 14) return ago(n, 'day');
  if (Math.abs(n) < 63) return ago(Math.round(n / 7), 'week');
  return ago(differenceInCalendarMonths(cursor, now), 'month');
}
