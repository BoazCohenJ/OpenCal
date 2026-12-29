import { addDays, addMinutes, differenceInMinutes, format, min as earliest, startOfDay } from 'date-fns';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { QuickCreateValues } from '../../components/QuickCreatePanel';
import type { ToastOptions } from '../../components/Toast';
import type { ViewMode } from '../../components/ViewMenu';
import type { Calendar } from '../../models/Calendar';
import type { Event } from '../../models/Event';
import type { NotificationPrefs } from '../../models/NotificationPrefs';
import type { RootStackParamList } from '../../navigation/types';
import { buildNewEvent } from '../../services/newEvent';
import { dayKey } from '../../utils/dates';
import type { DraftProps, DraftRange } from '../../views/draft';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

type DraftState = DraftRange & QuickCreateValues & { page: string; anchor: { x: number; y: number } };

interface UseCalendarDraftOptions {
  mode: ViewMode;
  cursor: Date;
  desktop: boolean;
  defaultEventMinutes: number;
  defaultCalendarId: string;
  calendarsById: Record<string, Calendar>;
  notificationPrefs: NotificationPrefs;
  primaryColor: string;
  navigation: NativeStackNavigationProp<RootStackParamList, 'Calendar'>;
  saveEvent: (event: Event) => void;
  deleteEvent: (id: string) => void;
  showToast: (options: ToastOptions) => void;
}

export function useCalendarDraft({
  mode,
  cursor,
  desktop,
  defaultEventMinutes,
  defaultCalendarId,
  calendarsById,
  notificationPrefs,
  primaryColor,
  navigation,
  saveEvent,
  deleteEvent,
  showToast,
}: UseCalendarDraftOptions) {
  // The new-event pill from tapping an empty time, with what the desktop panel has typed so far.
  // It belongs to the page it was made on and disappears when the view or date changes.
  const [draft, setDraft] = useState<DraftState | null>(null);
  const draftPage = `${mode}:${dayKey(cursor)}`;
  const activeDraft = draft?.page === draftPage ? draft : null;
  const slotContext = useRef({ activeDraft, draftPage, defaultEventMinutes, defaultCalendarId });
  useLayoutEffect(() => {
    slotContext.current = { activeDraft, draftPage, defaultEventMinutes, defaultCalendarId };
  });

  /** Tapping an empty time drops the pill there, or moves the one already showing (keeping its length). */
  const pressSlot = useCallback((start: Date, anchor: { x: number; y: number }) => {
    const { activeDraft: keep, draftPage: page, defaultEventMinutes: defaultMins, defaultCalendarId: calId } = slotContext.current;
    const minutes = keep ? differenceInMinutes(keep.end, keep.start) : defaultMins;
    const end = earliest([addMinutes(start, minutes), addDays(startOfDay(start), 1)]);
    setDraft({ title: '', location: '', calendarId: calId, ...keep, page, start, end, anchor });
  }, []);

  const closeDraft = () => setDraft(null);

  /** Add details (phones) or More options (desktop): the full editor, starting from the pill. */
  const openDraftEditor = useCallback(() => {
    const current = slotContext.current.activeDraft;
    if (!current) return;
    const { start, end, title, location, calendarId } = current;
    setDraft(null);
    navigation.navigate('EventEdit', {
      draft: {
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        title: title.trim() || undefined,
        location: location.trim() || undefined,
        calendarId: calendarId || undefined,
      },
    });
  }, [navigation]);

  /** Save in the desktop panel: adds the event with its calendar's defaults; the toast offers Undo. */
  const saveDraft = () => {
    if (!activeDraft || !activeDraft.title.trim()) return;
    const { start, end, title, location, calendarId } = activeDraft;
    const event = buildNewEvent(
      { startDate: start.toISOString(), endDate: end.toISOString(), title: title.trim(), location: location.trim() || undefined, calendarId: calendarId || undefined },
      defaultCalendarId,
      calendarsById,
      notificationPrefs,
    );
    setDraft(null);
    saveEvent(event);
    showToast({ icon: 'check', message: `Added ${event.title} · ${format(start, 'EEE h:mm a')}`, actionLabel: 'Undo', onAction: () => deleteEvent(event.id) });
  };

  const patchDraft = (patch: Partial<QuickCreateValues>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const draftColor = (activeDraft && calendarsById[activeDraft.calendarId]?.color) || primaryColor;
  const draftProps = useMemo<DraftProps | null>(
    () =>
      activeDraft
        ? {
            range: { start: activeDraft.start, end: activeDraft.end },
            color: draftColor,
            label: activeDraft.title.trim() || 'New event',
            onChange: (r) => setDraft((d) => (d ? { ...d, ...r } : d)),
            onPress: desktop ? undefined : openDraftEditor,
          }
        : null,
    [activeDraft, draftColor, desktop, openDraftEditor],
  );

  return {
    activeDraft,
    draftProps,
    pressSlot,
    closeDraft,
    openDraftEditor,
    saveDraft,
    patchDraft,
  };
}
