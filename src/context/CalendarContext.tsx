import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, InteractionManager } from 'react-native';
import type { Birthday } from '../models/Birthday';
import type { Calendar } from '../models/Calendar';
import type { Event } from '../models/Event';
import {
  normalizeNotificationPrefs,
  type NotificationPrefs,
} from '../models/NotificationPrefs';
import type { ColorRule } from '../models/ColorRule';
import type { SavedColor } from '../models/SavedColor';
import type { EventTemplate } from '../models/Template';
import { APP_VERSION } from '../services/appInfo';
import { createBackup, type Backup } from '../services/backup';
import { BIRTHDAYS_CALENDAR_ID, expandBirthdays } from '../services/birthdays';
import * as db from '../services/database';
import { isFloating, migrateLegacyAllDay, withStoredTimes } from '../services/eventTimes';
import { rescheduleReminders, type ScheduleResult } from '../services/notifications';
import { expandEvents, getEffectiveColor, type Occurrence } from '../services/occurrences';
import { syncEqual } from '../services/syncEqual';
import {
  BIRTHDAYS_KEY,
  COLOR_RULES_KEY,
  FLOATING_DEFAULT_KEY,
  DEFAULT_EVENT_MINUTES_KEY,
  DEFAULT_CALENDAR_KEY,
  HIDDEN_CALENDARS_KEY,
  NOTIFICATION_PREFS_KEY,
  ONBOARDING_DONE_KEY,
  SAVED_COLORS_KEY,
  SHOW_ALL_EVENTS_KEY,
  THEME_MODE_KEY,
} from '../services/settingKeys';
import type { ThemeMode } from '../theme';
import { deviceTimeZone, isFloatingISO } from '../utils/dates';
import { newId } from '../utils/id';

/** The order loadEvents gives: by stored start. */
const byStart = (a: Event, b: Event): number => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0);
/**
 * `fresh`, reusing the objects in `prev` that haven't changed (and `prev` itself when nothing did).
 * Unchanged events keep the repeats already worked out for them (see expandEvent), and an unchanged
 * list doesn't re-render anything.
 */
function keepUnchanged<T extends { id: string }>(prev: T[], fresh: T[]): T[] {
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

const DEFAULT_CALENDARS = [
  { name: 'Personal', color: '#4F6BED' },
  { name: 'Work', color: '#F2994A' },
];

export interface ImportSummary {
  calendars: number;
  events: number;
  templates: number;
  birthdays: number;
}

/** Where imported .ics events go: an existing calendar, or a new one. */
export type ImportTarget = { calendarId: string } | { newCalendar: { name: string; color: string } };

interface CalendarContextValue {
  ready: boolean;
  error: string | null;
  calendars: Calendar[];
  calendarsById: Record<string, Calendar>;
  events: Event[];
  templates: EventTemplate[];
  allTags: string[];
  /** Calendar ids (plus `BIRTHDAYS_CALENDAR_ID` for birthdays) currently shown. */
  visibleCalendarIds: string[];
  toggleCalendarVisibility: (id: string) => void;
  saveCalendar: (calendar: Calendar) => void;
  /** Deletes a calendar; `plan` maps each of its event ids to a target calendar id, or null to delete. */
  deleteCalendarWithPlan: (id: string, plan: Record<string, string | null>, templatesTo: string | null) => void;
  saveEvent: (event: Event) => void;
  saveEvents: (events: Event[]) => void;
  deleteEvent: (id: string) => void;
  deleteEvents: (ids: string[]) => void;
  saveTemplate: (template: EventTemplate) => void;
  deleteTemplate: (id: string) => void;
  moveTemplate: (id: string, direction: -1 | 1) => void;
  getEffectiveColor: (event: Event) => string;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  /** False until this device has finished or skipped the welcome tour. */
  onboardingDone: boolean;
  completeOnboarding: () => void;
  /** Colors the user named in the color picker, oldest first. */
  savedColors: SavedColor[];
  /** Adds a named color, or renames it if that hex is already saved. */
  saveColor: (name: string, hex: string) => void;
  deleteSavedColor: (id: string) => void;
  /** Keyword color rules in priority order: the first rule found in an event's title colors it. */
  colorRules: ColorRule[];
  /** Adds a rule, or updates the one with the same id. */
  saveColorRule: (rule: ColorRule) => void;
  deleteColorRule: (id: string) => void;
  moveColorRule: (id: string, direction: -1 | 1) => void;
  /** Whether new events get floating time (see Event.floating). */
  floatingByDefault: boolean;
  setFloatingByDefault: (value: boolean) => void;
  /** How long a new event lasts when it's created by tapping the grid or with New event. */
  defaultEventMinutes: number;
  setDefaultEventMinutes: (minutes: number) => void;
  /** "Show all events" in the View menu: folded calendars show every event (per device). */
  showAllEvents: boolean;
  setShowAllEvents: (value: boolean) => void;
  /** The calendar new events start in (the saved choice, else "Personal", else the first calendar). */
  defaultCalendarId: string;
  setDefaultCalendarId: (id: string) => void;
  /** Sorted by name. Each one shows up on the calendar every year as an all-day event. */
  birthdays: Birthday[];
  saveBirthday: (birthday: Birthday) => void;
  deleteBirthday: (id: string) => void;
  notificationPrefs: NotificationPrefs;
  updateNotificationPrefs: (patch: Partial<NotificationPrefs>) => void;
  /** Result of the most recent reminder scheduling pass (null until the first one finishes). */
  reminderStatus: ScheduleResult | null;
  /** Re-runs scheduling now; with askPermission it may show the OS permission prompt. */
  refreshReminders: (options?: { askPermission?: boolean; askAlways?: boolean }) => Promise<ScheduleResult>;
  /** Everything as a JSON backup file (see services/backup.ts). */
  createBackupFile: () => string;
  /** Merge adds and updates by id; replace wipes calendars, events, stamps and birthdays first and restores settings. */
  importBackup: (backup: Backup, mode: 'merge' | 'replace') => ImportSummary;
  /** Re-reads everything a sync can change (calendars, events, stamps, birthdays, colors) from the database. */
  reloadSyncedData: () => void;
  /** Adds events (e.g. from an .ics file), updating ones with the same id. */
  importEvents: (events: Event[], target: ImportTarget) => { added: number; updated: number };
  /** Occurrences in [start, end), birthdays included. Excludes hidden calendars unless includeHidden is set. */
  getOccurrences: (start: Date, end: Date, options?: { includeHidden?: boolean }) => Occurrence[];
}

const CalendarContext = createContext<CalendarContextValue | undefined>(undefined);

export const useCalendarContext = (): CalendarContextValue => {
  const ctx = useContext(CalendarContext);
  if (!ctx) throw new Error('useCalendarContext must be used within a CalendarProvider');
  return ctx;
};

interface InitialData {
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
function loadInitialData(): { data: InitialData; error: null } | { data: null; error: string } {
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

export function CalendarProvider({ children }: { children: React.ReactNode }) {
  const [initial] = useState(loadInitialData);
  // The database is synchronous, so data is ready on the first render.
  const ready = true;
  const error = initial.error;
  const [calendars, setCalendars] = useState<Calendar[]>(initial.data?.calendars ?? []);
  const [events, setEvents] = useState<Event[]>(initial.data?.events ?? []);
  const [templates, setTemplates] = useState<EventTemplate[]>(initial.data?.templates ?? []);
  const [hiddenCalendarIds, setHiddenCalendarIds] = useState<string[]>(initial.data?.hiddenCalendarIds ?? []);
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>(
    () => initial.data?.notificationPrefs ?? normalizeNotificationPrefs(null),
  );
  const [reminderStatus, setReminderStatus] = useState<ScheduleResult | null>(null);
  const [themeMode, setThemeModeState] = useState<ThemeMode>(initial.data?.themeMode ?? 'system');
  const [savedColors, setSavedColors] = useState<SavedColor[]>(initial.data?.savedColors ?? []);
  const [colorRules, setColorRules] = useState<ColorRule[]>(initial.data?.colorRules ?? []);
  const [birthdays, setBirthdays] = useState<Birthday[]>(initial.data?.birthdays ?? []);
  const [floatingByDefault, setFloatingByDefaultState] = useState(initial.data?.floatingByDefault ?? false);
  const [defaultEventMinutes, setDefaultEventMinutesState] = useState(initial.data?.defaultEventMinutes ?? 60);
  const [showAllEvents, setShowAllEventsState] = useState(initial.data?.showAllEvents ?? false);
  const [savedDefaultCalendarId, setSavedDefaultCalendarId] = useState<string | null>(initial.data?.savedDefaultCalendarId ?? null);
  const defaultCalendarId =
    calendars.find((c) => c.id === savedDefaultCalendarId)?.id ?? calendars.find((c) => c.name === 'Personal')?.id ?? calendars[0]?.id ?? '';

  const calendarsById = useMemo(() => {
    const map: Record<string, Calendar> = {};
    for (const c of calendars) map[c.id] = c;
    return map;
  }, [calendars]);

  const hiddenSet = useMemo(() => new Set(hiddenCalendarIds), [hiddenCalendarIds]);
  const visibleEvents = useMemo(
    () => (hiddenSet.size ? events.filter((e) => !hiddenSet.has(e.calendarId)) : events),
    [events, hiddenSet],
  );
  const visibleCalendarIds = useMemo(
    () => [...calendars.map((c) => c.id), BIRTHDAYS_CALENDAR_ID].filter((id) => !hiddenSet.has(id)),
    [calendars, hiddenSet],
  );

  const allTags = useMemo(
    () => Array.from(new Set(events.flatMap((e) => e.tags))).sort((a, b) => a.localeCompare(b)),
    [events],
  );

  const latest = useRef({ events, calendarsById, notificationPrefs });
  useEffect(() => {
    latest.current = { events, calendarsById, notificationPrefs };
  }, [events, calendarsById, notificationPrefs]);

  const refreshReminders = useCallback(async (options?: { askPermission?: boolean; askAlways?: boolean }) => {
    const { events: ev, calendarsById: cals, notificationPrefs: prefs } = latest.current;
    const result = await rescheduleReminders(ev, cals, prefs, options);
    setReminderStatus((prev) =>
      prev &&
      prev.scheduled === result.scheduled &&
      prev.truncated === result.truncated &&
      prev.status === result.status &&
      prev.next?.getTime() === result.next?.getTime()
        ? prev
        : result,
    );
    return result;
  }, []);

  // Set once the first (delayed) planning pass has run; until then a foreground event is the launch
  // itself, which that pass already covers.
  const remindersPlanned = useRef(false);
  // Keep scheduled reminders in sync with data and prefs (debounced). Asking for permission here
  // is fine: it only happens once reminders actually exist, and the OS shows the prompt at most once.
  useEffect(() => {
    if (!ready || error) return;
    let task: { cancel: () => void } | undefined;
    // Planning expands every event with a reminder, so let startup animations and taps finish first.
    const id = setTimeout(() => {
      task = InteractionManager.runAfterInteractions(() => {
        remindersPlanned.current = true;
        void refreshReminders({ askPermission: true });
      });
    }, 800);
    return () => {
      clearTimeout(id);
      task?.cancel();
    };
  }, [ready, error, events, calendarsById, notificationPrefs, refreshReminders]);

  // Only the next `horizonDays` are queued, so top the queue up (and pick up permission changes
  // made in system settings) whenever the app returns to the foreground — after initial taps settle.
  useEffect(() => {
    if (!ready || error) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let task: { cancel: () => void } | undefined;
    const cancel = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      task?.cancel();
      task = undefined;
    };
    const sub = AppState.addEventListener('change', (state) => {
      cancel();
      // Android reports 'active' right after a cold start too; skip it so planning waits for the first frame.
      if (state === 'active' && remindersPlanned.current) {
        timer = setTimeout(() => {
          task = InteractionManager.runAfterInteractions(() => {
            void refreshReminders();
          });
        }, 500);
      }
    });
    return () => {
      cancel();
      sub.remove();
    };
  }, [ready, error, refreshReminders]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    db.setSetting(THEME_MODE_KEY, mode);
    setThemeModeState(mode);
  }, []);

  const [onboardingDone, setOnboardingDone] = useState(initial.data?.onboardingDone ?? true);
  const completeOnboarding = useCallback(() => {
    db.setSetting(ONBOARDING_DONE_KEY, true);
    setOnboardingDone(true);
  }, []);

  const saveColor = useCallback((name: string, hex: string) => {
    setSavedColors((prev) => {
      const upper = hex.toUpperCase();
      const existing = prev.find((c) => c.hex === upper);
      const next = existing
        ? prev.map((c) => (c.id === existing.id ? { ...c, name } : c))
        : [...prev, { id: newId(), name, hex: upper }];
      db.setSetting(SAVED_COLORS_KEY, next);
      return next;
    });
  }, []);

  const deleteSavedColor = useCallback((id: string) => {
    setSavedColors((prev) => {
      const next = prev.filter((c) => c.id !== id);
      db.setSetting(SAVED_COLORS_KEY, next);
      return next;
    });
  }, []);

  const saveColorRule = useCallback((rule: ColorRule) => {
    setColorRules((prev) => {
      const next = prev.some((r) => r.id === rule.id) ? prev.map((r) => (r.id === rule.id ? rule : r)) : [...prev, rule];
      db.setSetting(COLOR_RULES_KEY, next);
      return next;
    });
  }, []);

  const deleteColorRule = useCallback((id: string) => {
    setColorRules((prev) => {
      const next = prev.filter((r) => r.id !== id);
      db.setSetting(COLOR_RULES_KEY, next);
      return next;
    });
  }, []);

  const moveColorRule = useCallback((id: string, direction: -1 | 1) => {
    setColorRules((prev) => {
      const from = prev.findIndex((r) => r.id === id);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[from], next[to]] = [next[to]!, next[from]!];
      db.setSetting(COLOR_RULES_KEY, next);
      return next;
    });
  }, []);

  const setFloatingByDefault = useCallback((value: boolean) => {
    db.setSetting(FLOATING_DEFAULT_KEY, value);
    setFloatingByDefaultState(value);
  }, []);
  const setShowAllEvents = useCallback((value: boolean) => {
    db.setSetting(SHOW_ALL_EVENTS_KEY, value);
    setShowAllEventsState(value);
  }, []);

  const setDefaultEventMinutes = useCallback((minutes: number) => {
    db.setSetting(DEFAULT_EVENT_MINUTES_KEY, minutes);
    setDefaultEventMinutesState(minutes);
  }, []);

  const setDefaultCalendarId = useCallback((id: string) => {
    db.setSetting(DEFAULT_CALENDAR_KEY, id);
    setSavedDefaultCalendarId(id);
  }, []);

  const saveBirthday = useCallback((birthday: Birthday) => {
    setBirthdays((prev) => {
      const next = [...prev.filter((b) => b.id !== birthday.id), birthday].sort((a, b) => a.name.localeCompare(b.name));
      db.setSetting(BIRTHDAYS_KEY, next);
      return next;
    });
  }, []);

  const deleteBirthday = useCallback((id: string) => {
    setBirthdays((prev) => {
      const next = prev.filter((b) => b.id !== id);
      db.setSetting(BIRTHDAYS_KEY, next);
      return next;
    });
  }, []);

  const updateNotificationPrefs = useCallback((patch: Partial<NotificationPrefs>) => {
    setNotificationPrefs((prev) => {
      const next = normalizeNotificationPrefs({ ...prev, ...patch });
      db.setSetting(NOTIFICATION_PREFS_KEY, next);
      return next;
    });
  }, []);

  const toggleCalendarVisibility = useCallback((id: string) => {
    setHiddenCalendarIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      db.setSetting(HIDDEN_CALENDARS_KEY, next);
      return next;
    });
  }, []);

  const saveCalendar = useCallback((calendar: Calendar) => {
    db.saveCalendar(calendar);
    const calendarsNow = db.loadCalendars();
    setCalendars((prev) => keepUnchanged(prev, calendarsNow));
  }, []);

  const deleteCalendarWithPlan = useCallback(
    (id: string, plan: Record<string, string | null>, templatesTo: string | null) => {
      db.deleteCalendarWithPlan(id, plan, templatesTo);
      setCalendars(db.loadCalendars());
      setEvents(db.loadEvents());
      setTemplates(db.loadTemplates());
      setHiddenCalendarIds((prev) => {
        const next = prev.filter((x) => x !== id);
        db.setSetting(HIDDEN_CALENDARS_KEY, next);
        return next;
      });
    },
    [],
  );

  /**
   * Re-reads just these events after a write (deleted ones drop out). Every other event keeps its
   * object, and with it the occurrences already worked out for it (see expandEvent).
   */
  const reloadEvents = useCallback((ids: string[]) => {
    const fresh = db.loadEvents(ids);
    const changed = new Set(ids);
    setEvents((prev) => [...prev.filter((e) => !changed.has(e.id)), ...fresh].sort(byStart));
  }, []);

  const reloadSyncedData = useCallback(() => {
    const calendarsNow = db.loadCalendars();
    const eventsNow = db.loadEvents();
    const templatesNow = db.loadTemplates();
    setCalendars((prev) => keepUnchanged(prev, calendarsNow));
    setEvents((prev) => keepUnchanged(prev, eventsNow));
    setTemplates((prev) => keepUnchanged(prev, templatesNow));
    setBirthdays(db.getSetting<Birthday[]>(BIRTHDAYS_KEY, []));
    setSavedColors(db.getSetting<SavedColor[]>(SAVED_COLORS_KEY, []));
    setColorRules(db.getSetting<ColorRule[]>(COLOR_RULES_KEY, []));
  }, []);

  const saveEvent = useCallback(
    (event: Event) => {
      db.saveEvent(withStoredTimes(event, floatingByDefault));
      reloadEvents([event.id]);
    },
    [floatingByDefault, reloadEvents],
  );

  const saveEvents = useCallback(
    (list: Event[]) => {
      if (!list.length) return;
      db.saveEvents(list.map((e) => withStoredTimes(e, floatingByDefault)));
      reloadEvents(list.map((e) => e.id));
    },
    [floatingByDefault, reloadEvents],
  );

  const deleteEvent = useCallback(
    (id: string) => {
      db.deleteEvent(id);
      reloadEvents([id]);
    },
    [reloadEvents],
  );

  const deleteEvents = useCallback(
    (ids: string[]) => {
      if (!ids.length) return;
      db.deleteEvents(ids);
      reloadEvents(ids);
    },
    [reloadEvents],
  );

  const saveTemplate = useCallback(
    (template: EventTemplate) => {
      const isNew = !templates.some((t) => t.id === template.id);
      db.saveTemplate(isNew ? { ...template, sortOrder: templates.length } : template);
      setTemplates(db.loadTemplates());
    },
    [templates],
  );

  const deleteTemplate = useCallback((id: string) => {
    db.deleteTemplate(id);
    setTemplates(db.loadTemplates());
  }, []);

  const moveTemplate = useCallback(
    (id: string, direction: -1 | 1) => {
      const index = templates.findIndex((t) => t.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= templates.length) return;
      const ids = templates.map((t) => t.id);
      const tmp = ids[index]!;
      ids[index] = ids[target]!;
      ids[target] = tmp;
      db.saveTemplateOrder(ids);
      setTemplates(db.loadTemplates());
    },
    [templates],
  );

  const effectiveColor = useCallback(
    (event: Event) => getEffectiveColor(event, calendarsById[event.calendarId], colorRules),
    [calendarsById, colorRules],
  );

  const createBackupFile = useCallback(
    () =>
      createBackup({
        appVersion: APP_VERSION,
        calendars,
        events,
        templates,
        birthdays,
        settings: { themeMode, notificationPrefs, savedColors, colorRules, hiddenCalendarIds },
      }),
    [calendars, events, templates, birthdays, themeMode, notificationPrefs, savedColors, colorRules, hiddenCalendarIds],
  );

  const importBackup = useCallback(
    (backup: Backup, mode: 'merge' | 'replace'): ImportSummary => {
      const replace = mode === 'replace';
      let incomingCalendars = backup.calendars;
      if (replace && !incomingCalendars.length) {
        incomingCalendars = [{ id: newId(), name: DEFAULT_CALENDARS[0]!.name, color: DEFAULT_CALENDARS[0]!.color, sortOrder: 0, pauseWindows: [] }];
      }
      // Keep every reference valid: events need a calendar, stamps may have none.
      const known = new Set([...(replace ? [] : calendars.map((c) => c.id)), ...incomingCalendars.map((c) => c.id)]);
      const fallback = incomingCalendars[0]?.id ?? calendars[0]?.id ?? '';
      const eventsIn = backup.events.map((e) =>
        withStoredTimes(known.has(e.calendarId) ? e : { ...e, calendarId: fallback }, false),
      );
      const templatesIn = backup.templates.map((t) => (known.has(t.calendarId) ? t : { ...t, calendarId: '' }));
      db.importData({ calendars: incomingCalendars, events: eventsIn, templates: templatesIn }, replace);
      setCalendars(db.loadCalendars());
      setEvents(db.loadEvents());
      setTemplates(db.loadTemplates());

      const nextBirthdays = [
        ...(replace ? [] : birthdays.filter((b) => !backup.birthdays.some((x) => x.id === b.id))),
        ...backup.birthdays,
      ].sort((a, b) => a.name.localeCompare(b.name));
      db.setSetting(BIRTHDAYS_KEY, nextBirthdays);
      setBirthdays(nextBirthdays);

      const s = backup.settings;
      const incomingColors = s.savedColors ?? [];
      const nextColors = replace
        ? incomingColors
        : [...savedColors, ...incomingColors.filter((c) => !savedColors.some((x) => x.hex === c.hex))];
      db.setSetting(SAVED_COLORS_KEY, nextColors);
      setSavedColors(nextColors);
      const incomingRules = s.colorRules ?? [];
      const nextRules = replace
        ? incomingRules
        : [...colorRules, ...incomingRules.filter((r) => !colorRules.some((x) => x.keyword.toLowerCase() === r.keyword.toLowerCase()))];
      db.setSetting(COLOR_RULES_KEY, nextRules);
      setColorRules(nextRules);
      if (replace) {
        const hidden = s.hiddenCalendarIds ?? [];
        db.setSetting(HIDDEN_CALENDARS_KEY, hidden);
        setHiddenCalendarIds(hidden);
        if (s.notificationPrefs) {
          const prefs = normalizeNotificationPrefs(s.notificationPrefs);
          db.setSetting(NOTIFICATION_PREFS_KEY, prefs);
          setNotificationPrefs(prefs);
        }
        if (s.themeMode) setThemeMode(s.themeMode);
      }
      return {
        calendars: incomingCalendars.length,
        events: eventsIn.length,
        templates: templatesIn.length,
        birthdays: backup.birthdays.length,
      };
    },
    [calendars, birthdays, savedColors, colorRules, setThemeMode],
  );

  const importEvents = useCallback(
    (list: Event[], target: ImportTarget) => {
      let calendarId: string;
      const newCalendars: Calendar[] = [];
      if ('newCalendar' in target) {
        calendarId = newId();
        newCalendars.push({ id: calendarId, ...target.newCalendar, sortOrder: calendars.length, pauseWindows: [] });
      } else {
        calendarId = target.calendarId;
      }
      const existing = new Set(events.map((e) => e.id));
      const incoming = [...new Map(list.map((e) => [e.id, withStoredTimes({ ...e, calendarId }, false)] as const)).values()];
      db.importData({ calendars: newCalendars, events: incoming, templates: [] }, false);
      if (newCalendars.length) setCalendars(db.loadCalendars());
      reloadEvents(incoming.map((e) => e.id));
      const updated = incoming.filter((e) => existing.has(e.id)).length;
      return { added: incoming.length - updated, updated };
    },
    [calendars, events, reloadEvents],
  );

  const getOccurrences = useCallback(
    (start: Date, end: Date, options?: { includeHidden?: boolean }) => {
      const includeHidden = options?.includeHidden ?? false;
      const source = includeHidden ? events : visibleEvents;
      const occurrences = expandEvents(source, calendarsById, start, end, colorRules);
      if (!birthdays.length || (!includeHidden && hiddenSet.has(BIRTHDAYS_CALENDAR_ID))) return occurrences;
      // All-day items first on a day, the same order expandEvents gives (start asc, longer first).
      return [...expandBirthdays(birthdays, start, end), ...occurrences].sort(
        (a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime(),
      );
    },
    [events, visibleEvents, calendarsById, hiddenSet, birthdays, colorRules],
  );

  const value = useMemo<CalendarContextValue>(
    () => ({
      ready,
      error,
      calendars,
      calendarsById,
      events,
      templates,
      allTags,
      visibleCalendarIds,
      toggleCalendarVisibility,
      saveCalendar,
      deleteCalendarWithPlan,
      saveEvent,
      saveEvents,
      deleteEvent,
      deleteEvents,
      saveTemplate,
      deleteTemplate,
      moveTemplate,
      getEffectiveColor: effectiveColor,
      themeMode,
      setThemeMode,
      onboardingDone,
      completeOnboarding,
      savedColors,
      saveColor,
      deleteSavedColor,
      colorRules,
      saveColorRule,
      deleteColorRule,
      moveColorRule,
      floatingByDefault,
      setFloatingByDefault,
      defaultEventMinutes,
      setDefaultEventMinutes,
      showAllEvents,
      setShowAllEvents,
      defaultCalendarId,
      setDefaultCalendarId,
      birthdays,
      saveBirthday,
      deleteBirthday,
      notificationPrefs,
      updateNotificationPrefs,
      reminderStatus,
      refreshReminders,
      createBackupFile,
      importBackup,
      reloadSyncedData,
      importEvents,
      getOccurrences,
    }),
    [
      ready, error, calendars, calendarsById, events, templates, allTags, visibleCalendarIds,
      toggleCalendarVisibility, saveCalendar, deleteCalendarWithPlan, saveEvent, saveEvents, deleteEvent, deleteEvents,
      saveTemplate, deleteTemplate, moveTemplate, effectiveColor, themeMode, setThemeMode, onboardingDone, completeOnboarding, savedColors, saveColor, deleteSavedColor,
      colorRules, saveColorRule, deleteColorRule, moveColorRule, floatingByDefault, setFloatingByDefault, defaultEventMinutes, setDefaultEventMinutes, showAllEvents, setShowAllEvents, defaultCalendarId, setDefaultCalendarId, birthdays, saveBirthday, deleteBirthday, notificationPrefs, updateNotificationPrefs,
      reminderStatus, refreshReminders, createBackupFile, importBackup, reloadSyncedData, importEvents, getOccurrences,
    ],
  );

  return <CalendarContext.Provider value={value}>{children}</CalendarContext.Provider>;
}
