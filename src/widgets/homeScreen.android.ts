import { AppState } from 'react-native';
import { getWidgetInfo, requestPinWidget, requestWidgetUpdateById } from 'react-native-android-widget';
import { renderCalendarWidget, WIDGET_NAMES } from './render';

export const widgetsSupported = true;

/** Something the widgets show has changed since they were last drawn. */
let stale = false;
let drawing = false;

const appOpen = () => AppState.currentState === 'active';

/**
 * Redraws every OpenCal widget once the app is out of sight (or now, if it already is).
 *
 * The widget library draws on React Native's native modules thread, which also carries every
 * animation command. A widget with a long list takes seconds, and until it's done a swipe, a sheet or
 * a slide in the app stays where it is and then plays late. Nobody sees the widgets while the app is
 * open, so they wait.
 */
export function markWidgetsStale(): void {
  stale = true;
  if (!appOpen()) void drawStaleWidgets();
}

/** Redraws the widgets when leaving the app, if anything changed. */
export function watchAppLeave(): void {
  AppState.addEventListener('change', (state) => {
    if (state === 'background') void drawStaleWidgets();
  });
}

/** One at a time, stopping between two when the app is opened again. No timers: they don't run in the background. */
async function drawStaleWidgets(): Promise<void> {
  if (drawing) return;
  drawing = true;
  try {
    while (stale && !appOpen()) {
      stale = false;
      for (const widgetName of WIDGET_NAMES) {
        for (const widgetId of await placedWidgetIds(widgetName)) {
          if (appOpen()) {
            stale = true;
            return;
          }
          await requestWidgetUpdateById({ widgetName, widgetId, renderWidget: renderCalendarWidget }).catch((error: unknown) =>
            console.warn(`Couldn't update the ${widgetName} widget`, error),
          );
          // The drawing itself is only queued by now; an answer from the same thread means it's done.
          await placedWidgetIds(widgetName);
        }
      }
    }
  } finally {
    drawing = false;
  }
}

/** Asks the launcher to place a widget; false when it can't (then it's added from the launcher's widget list). */
export async function addWidgetToHomeScreen(widgetName: string): Promise<boolean> {
  try {
    return await requestPinWidget({ widgetName });
  } catch {
    return false;
  }
}

/** Ids of the placed widgets of one kind. */
export async function placedWidgetIds(widgetName: string): Promise<number[]> {
  try {
    return (await getWidgetInfo(widgetName)).map((w) => w.widgetId);
  } catch {
    return [];
  }
}
