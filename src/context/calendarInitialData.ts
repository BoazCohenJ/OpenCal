import type { Birthday } from '../models/Birthday';
import type { Calendar } from '../models/Calendar';
import type { ColorRule } from '../models/ColorRule';
import type { Event } from '../models/Event';
import { normalizeNotificationPrefs, type NotificationPrefs } from '../models/NotificationPrefs';
import type { SavedColor } from '../models/SavedColor';
import type { EventTemplate } from '../models/Template';
import * as db from '../services/database';
import { isFloating, migrateLegacyAllDay, withStoredTimes } from '../services/eventTimes';
import {
  BIRTHDAYS_KEY,
  COLOR_RULES_KEY,
  DEFAULT_CALENDAR_KEY,
  DEFAULT_EVENT_MINUTES_KEY,
  FLOATING_DEFAULT_KEY,
  HIDDEN_CALENDARS_KEY,
  NOTIFICATION_PREFS_KEY,
  ONBOARDING_DONE_KEY,
  SAVED_COLORS_KEY,
  SHOW_ALL_EVENTS_KEY,
  THEME_MODE_KEY,
} from '../services/settingKeys';
import { syncEqual } from '../services/syncEqual';
import type { ThemeMode } from '../theme';
import { deviceTimeZone, isFloatingISO } from '../utils/dates';
import { newId } from '../utils/id';

/** The order loadEvents gives: by stored start. */
export const byStart = (a: Event, b: Event): number => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0);

/**
 * `fresh`, reusing the objects in `prev` that haven't changed (and `prev` itself when nothing did).
 * Unchanged events keep the repeats already worked out for them (see expandEvent), and an unchanged
 * list doesn't re-render anything.
 */
export function keepUnchanged<T extends { id: string }>(prev: T[], fresh: T[]): T[] {
  const byId = new Map(prev.map((x) => [x.id, x]));
  let same = prev.length === fresh.length;
  const next = fresh.map((x, i) => {
    const old = byId.get(x.id);
    if (old && syncEqual(old, x)) {
      if (prev[i] !== old) same = false;
      return old;
    }
    same = false;
    return x;
  });
  return same ? prev : next;
}

export const DEFAULT_CALENDARS = [
  { name: 'Personal', color: '#4F6BED' },
  { name: 'Work', color: '#F2994A' },
];

export interface InitialData {
  calendars: Calendar[];
  events: Event[];
  templates: EventTemplate[];
  hiddenCalendarIds: string[];
  themeMode: ThemeMode;
  notificationPrefs: NotificationPrefs;
  savedColors: SavedColor[];
  colorRules: ColorRule[];
  birthdays: Birthday[];
  floatingByDefault: boolean;
  defaultEventMinutes: number;
  showAllEvents: boolean;
  savedDefaultCalendarId: string | null;
  onboardingDone: boolean;
}

/** Opens (and if needed seeds) the database synchronously; runs once, before the first render. */
export function loadInitialData(): { data: InitialData; error: null } | { data: null; error: string } {
  try {
    db.initDatabase();
    let calendars = db.loadCalendars();
    if (calendars.length === 0) {
      DEFAULT_CALENDARS.forEach((c, i) =>
        db.saveCalendar({ id: newId(), name: c.name, color: c.color, sortOrder: i, pauseWindows: [] }),
      );
      calendars = db.loadCalendars();
    }
    // All-day events used to be stored as UTC instants, which shifted them by a day abroad. Store
    // them as wall-clock times, recovering each date from the zone it was created in (not the
    // phone's current one, in case the update is first opened while travelling).
    let events = db.loadEvents();
    const oldAllDay = events.filter((e) => e.isAllDay && !isFloatingISO(e.startDate));
    if (oldAllDay.length) {
      db.saveEvents(oldAllDay.map(migrateLegacyAllDay));
      events = db.loadEvents();
    }
    // Fixed events from before time zones were stored belong to the phone's zone at the time.
    const zoneless = events.filter((e) => !isFloating(e) && !e.timeZone);
    if (zoneless.length && deviceTimeZone()) {
      db.saveEvents(zoneless.map((e) => withStoredTimes(e, false)));
      events = db.loadEvents();
    }
    const templates = db.loadTemplates();
    const birthdays = db.getSetting<Birthday[]>(BIRTHDAYS_KEY, []);
    let onboardingDone = db.getSetting<boolean>(ONBOARDING_DONE_KEY, false);
    // People who used OpenCal before the tour existed skip it: anything of theirs is already here.
    if (!onboardingDone && (events.length || templates.length || birthdays.length || db.getSetting('syncServer', null))) {
      db.setSetting(ONBOARDING_DONE_KEY, true);
      onboardingDone = true;
    }
    return {
      error: null,
      data: {
        calendars,
        events,
        templates,
        onboardingDone,
        hiddenCalendarIds: db.getSetting<string[]>(HIDDEN_CALENDARS_KEY, []),
        themeMode: db.getSetting<ThemeMode>(THEME_MODE_KEY, 'system'),
        savedColors: db.getSetting<SavedColor[]>(SAVED_COLORS_KEY, []),
        colorRules: db.getSetting<ColorRule[]>(COLOR_RULES_KEY, []),
        birthdays,
        floatingByDefault: db.getSetting<boolean>(FLOATING_DEFAULT_KEY, false),
        defaultEventMinutes: db.getSetting<number>(DEFAULT_EVENT_MINUTES_KEY, 60),
        showAllEvents: db.getSetting<boolean>(SHOW_ALL_EVENTS_KEY, false),
        savedDefaultCalendarId: db.getSetting<string | null>(DEFAULT_CALENDAR_KEY, null),
        notificationPrefs: normalizeNotificationPrefs(
          db.getSetting<Partial<NotificationPrefs> | null>(NOTIFICATION_PREFS_KEY, null),
        ),
      },
    };
  } catch (e) {
    console.error('Failed to open the calendar database', e);
    return { data: null, error: e instanceof Error ? e.message : String(e) };
  }
}
