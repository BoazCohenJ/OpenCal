import { registerWidgetConfigurationScreen, registerWidgetTaskHandler } from 'react-native-android-widget';
import { watchAppLeave } from './homeScreen.android';
import { widgetTaskHandler } from './taskHandler';
import { WidgetConfigScreen } from './WidgetConfigScreen';

export function registerWidgets(): void {
  registerWidgetTaskHandler(widgetTaskHandler);
  watchAppLeave();
  // Asked for by Android when a widget is added (app.json → widgets → widgetFeatures).
  registerWidgetConfigurationScreen(WidgetConfigScreen);
}
