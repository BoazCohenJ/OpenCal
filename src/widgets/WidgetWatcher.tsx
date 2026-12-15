import { useEffect, useRef } from 'react';
import { InteractionManager } from 'react-native';
import { scheduleWidgetRefresh } from '../../modules/opencal-notifications';
import { useCalendarContext } from '../context/CalendarContext';
import type { Calendar } from '../models/Calendar';
import { BIRTHDAYS_CALENDAR_ID } from '../services/birthdays';
import { setLiveWidgetSource } from './data';
import { refreshWidgets } from './homeScreen';

/** Wait for a burst of edits (or a sync) to settle before redrawing. */
const DEBOUNCE_MS = 1000;
/** At launch the widgets already show this data, so only catch up (e.g. a new day) once the app has settled. */
const LAUNCH_DELAY_MS = 5000;

/**
 * Keeps home-screen widgets in step with the app: redraws them shortly after anything they show
 * changes. Android also redraws them every 30 minutes, which rolls "today" over. While the app is
 * running, widgets draw from its data (and the repeats it has already worked out) instead of
 * re-reading the database.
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

  const launched = useRef(false);
  useEffect(() => {
    const delay = launched.current ? DEBOUNCE_MS : LAUNCH_DELAY_MS;
    launched.current = true;
    let task: { cancel: () => void } | undefined;
    const id = setTimeout(() => {
      task = InteractionManager.runAfterInteractions(() => {
        void refreshWidgets();
      });
    }, delay);
    return () => {
      clearTimeout(id);
      task?.cancel();
    };
  }, [events, calendars, visibleCalendarIds, birthdays, colorRules, themeMode]);
  return null;
}
