/** Home-screen widgets are Android only (see homeScreen.android.ts); elsewhere these do nothing. */
export const widgetsSupported = false;

/** Has the widgets redrawn once the app is out of sight. */
export function markWidgetsStale(): void {}

export async function addWidgetToHomeScreen(_widgetName: string): Promise<boolean> {
  return false;
}

/** Ids of the placed widgets of one kind. */
export async function placedWidgetIds(_widgetName: string): Promise<number[]> {
  return [];
}
