import { AppState } from 'react-native';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { getWidgetPage, setWidgetPage, setWidgetSettings } from './data';
import { markWidgetsStale } from './homeScreen';
import { renderCalendarWidget } from './render';

/** Runs in the background whenever Android asks a widget to draw, or one of its buttons is tapped. */
export async function widgetTaskHandler({ widgetInfo, widgetAction, clickAction, renderWidget }: WidgetTaskHandlerProps) {
  if (widgetAction === 'WIDGET_DELETED') {
    setWidgetPage(widgetInfo.widgetId, null);
    setWidgetSettings(widgetInfo.widgetId, null);
    return;
  }
  // Android's regular redraw came while the app is open: it would hold up the app's animations.
  if (widgetAction === 'WIDGET_UPDATE' && AppState.currentState === 'active') {
    markWidgetsStale();
    return;
  }
  if (widgetAction === 'WIDGET_CLICK') {
    // Week and Month page through time in place; every other tap opens the app by itself.
    const page = getWidgetPage(widgetInfo.widgetId);
    if (clickAction === 'PREV') setWidgetPage(widgetInfo.widgetId, page - 1);
    else if (clickAction === 'NEXT') setWidgetPage(widgetInfo.widgetId, page + 1);
    else if (clickAction === 'TODAY') setWidgetPage(widgetInfo.widgetId, 0);
    else return;
  }
  try {
    renderWidget(renderCalendarWidget(widgetInfo));
  } catch (error) {
    console.error('Widget failed to draw', error);
  }
}
