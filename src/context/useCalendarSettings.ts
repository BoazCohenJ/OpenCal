import { useCallback, useState } from 'react';
import type { Birthday } from '../models/Birthday';
import type { ColorRule } from '../models/ColorRule';
import { normalizeNotificationPrefs, type NotificationPrefs } from '../models/NotificationPrefs';
import type { SavedColor } from '../models/SavedColor';
import * as db from '../services/database';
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
import type { ThemeMode } from '../theme';
import { newId } from '../utils/id';
import type { InitialData } from './calendarInitialData';

export function useCalendarSettings(initial: InitialData | null) {
  const [hiddenCalendarIds, setHiddenCalendarIds] = useState<string[]>(initial?.hiddenCalendarIds ?? []);
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>(
    () => initial?.notificationPrefs ?? normalizeNotificationPrefs(null),
  );
  const [themeMode, setThemeModeState] = useState<ThemeMode>(initial?.themeMode ?? 'system');
  const [savedColors, setSavedColors] = useState<SavedColor[]>(initial?.savedColors ?? []);
  const [colorRules, setColorRules] = useState<ColorRule[]>(initial?.colorRules ?? []);
  const [birthdays, setBirthdays] = useState<Birthday[]>(initial?.birthdays ?? []);
  const [floatingByDefault, setFloatingByDefaultState] = useState(initial?.floatingByDefault ?? false);
  const [defaultEventMinutes, setDefaultEventMinutesState] = useState(initial?.defaultEventMinutes ?? 60);
  const [showAllEvents, setShowAllEventsState] = useState(initial?.showAllEvents ?? false);
  const [savedDefaultCalendarId, setSavedDefaultCalendarId] = useState<string | null>(initial?.savedDefaultCalendarId ?? null);
  const [onboardingDone, setOnboardingDone] = useState(initial?.onboardingDone ?? true);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    db.setSetting(THEME_MODE_KEY, mode);
    setThemeModeState(mode);
  }, []);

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

  return {
    hiddenCalendarIds,
    setHiddenCalendarIds,
    notificationPrefs,
    setNotificationPrefs,
    themeMode,
    setThemeMode,
    savedColors,
    setSavedColors,
    colorRules,
    setColorRules,
    birthdays,
    setBirthdays,
    floatingByDefault,
    setFloatingByDefault,
    defaultEventMinutes,
    setDefaultEventMinutes,
    showAllEvents,
    setShowAllEvents,
    savedDefaultCalendarId,
    setDefaultCalendarId,
    onboardingDone,
    completeOnboarding,
    saveColor,
    deleteSavedColor,
    saveColorRule,
    deleteColorRule,
    moveColorRule,
    saveBirthday,
    deleteBirthday,
    updateNotificationPrefs,
    toggleCalendarVisibility,
  };
}
