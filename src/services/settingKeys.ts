/** Keys of the app_settings rows the app keeps its preferences in (see database.ts getSetting). */
export const HIDDEN_CALENDARS_KEY = 'hiddenCalendarIds';
export const NOTIFICATION_PREFS_KEY = 'notificationPrefs';
export const THEME_MODE_KEY = 'themeMode';
export const SAVED_COLORS_KEY = 'savedColors';
export const COLOR_RULES_KEY = 'colorRules';
export const BIRTHDAYS_KEY = 'birthdays';
export const FLOATING_DEFAULT_KEY = 'floatingByDefault';
export const DEFAULT_EVENT_MINUTES_KEY = 'defaultEventMinutes';
export const DEFAULT_CALENDAR_KEY = 'defaultCalendarId';
/** True once this device has finished or skipped the welcome tour (OnboardingScreen). Per device, never synced. */
export const ONBOARDING_DONE_KEY = 'onboardingDone';
/** "Show all events" in the View menu: unfolds every folded calendar. Per device, never synced. */
export const SHOW_ALL_EVENTS_KEY = 'showAllEvents';
/** Measured height of a Month week row, so Month draws once at the right size on launch. Per device, never synced. */
export const MONTH_ROW_HEIGHT_KEY = 'monthRowHeight';
