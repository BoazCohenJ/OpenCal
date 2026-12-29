import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { Event } from '../models/Event';
import type { FocusKind } from '../models/NotificationPrefs';

export type EventDraft = Partial<Omit<Event, 'id'>>;

export type RootStackParamList = {
  /** Set by widget links (opencal://calendar?mode=day&date=2026-10-11) to open a view at a date. */
  Calendar: { mode?: string; date?: string } | undefined;
  /** `importId`: a new event from an invitation keeps the invite's id, so opening it again updates it. */
  EventEdit: { eventId?: string; occurrenceStart?: string; draft?: EventDraft; fromQuickAdd?: boolean; importId?: string } | undefined;
  /** `sharedText`: text shared to OpenCal from another app (a message, a note), kept as the description.
   * `start`: when the event is unless the text says otherwise. */
  QuickAdd: { sharedText?: string; start?: string } | undefined;
  Stamp: { templateId?: string; start?: string } | undefined;
  /** The welcome tour: the first screen on a new device, reopened from Settings → About. */
  Onboarding: undefined;
  Settings: undefined;
  Notifications: undefined;
  FocusEdit: { windowId?: string; kind?: FocusKind } | undefined;
  Calendars: undefined;
  /** `subscribe`: a new calendar that follows a feed URL. */
  CalendarEdit: { calendarId?: string; subscribe?: boolean } | undefined;
  CalendarDelete: { calendarId: string };
  Templates: undefined;
  TemplateEdit: { templateId?: string } | undefined;
  /** `search`: opened from the calendar's search button, with the search box focused. */
  HiddenEvents: { search?: boolean } | undefined;
  /** Changes an AI assistant made through the sync server, to keep or undo. */
  Inbox: undefined;
  Birthdays: undefined;
  ColorRules: undefined;
  /** `incoming`: a calendar file opened with OpenCal from another app, shown ready to import. */
  ImportExport: { incoming?: { name: string; text: string } } | undefined;
  Sync: undefined;
  BirthdayEdit: { birthdayId?: string } | undefined;
  /** One home-screen widget's settings (Android). */
  WidgetSettings: { widgetName: string; widgetId: number };
};

export type ScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>;
