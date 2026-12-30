import { useEffect, useRef } from 'react';
import { scheduleWidgetRefresh } from '../../modules/opencal-notifications';
import { useCalendarContext } from '../context/CalendarContext';
import type { Calendar } from '../models/Calendar';
import { BIRTHDAYS_CALENDAR_ID } from '../services/birthdays';
import { setLiveWidgetSource } from './data';
import { markWidgetsStale } from './homeScreen';

/**
 * Keeps home-screen widgets in step with the app: when anything they show changed, they're redrawn
 * on leaving the app (see markWidgetsStale). Android also redraws them every 30 minutes, which rolls
 * "today" over. While the app is running, widgets draw from its data (and the repeats it has already
 * worked out) instead of re-reading the database.
 */
export function WidgetWatcher() {
  const { events, calendars, calendarsById, visibleCalendarIds, birthdays, colorRules, themeMode, getOccurrences } = useCalendarContext();
  useEffect(() => {
    const visible = new Set(visibleCalendarIds);
    const hidden = new Set([...calendars.map((c) => c.id), BIRTHDAYS_CALENDAR_ID].filter((id) => !visible.has(id)));
    setLiveWidgetSource({
      allOccurrences: (start, end) => getOccurrences(start, end, { includeHidden: true }),
      calendarsById: calendarsById as Record<string, Calendar>,
      hidden,
      themeMode,
    });
  }, [getOccurrences, calendars, calendarsById, visibleCalendarIds, themeMode]);
  useEffect(() => () => setLiveWidgetSource(null), []);

  // Android only redraws idle widgets on a slow timer, so also ask for a redraw at every midnight.
  useEffect(() => {
    scheduleWidgetRefresh().catch((error: unknown) => console.warn("Couldn't schedule the midnight widget refresh", error));
  }, []);

  // At launch the widgets already show this data.
  const launched = useRef(false);
  useEffect(() => {
    if (launched.current) markWidgetsStale();
    launched.current = true;
  }, [events, calendars, visibleCalendarIds, birthdays, colorRules, themeMode]);
  return null;
}
