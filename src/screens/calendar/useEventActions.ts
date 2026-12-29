import { format } from 'date-fns';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { RepeatDeleteChoice } from '../../components/RepeatDeleteSheet';
import type { ToastOptions } from '../../components/Toast';
import type { Calendar } from '../../models/Calendar';
import type { Event } from '../../models/Event';
import type { EventTemplate } from '../../models/Template';
import { occurrenceDayKey } from '../../services/eventTimes';
import { eventFromTemplate } from '../../services/templates';
import { dayKey, parseDayKey, parseTimestamp } from '../../utils/dates';
import { newId } from '../../utils/id';
import { endRuleBefore } from '../../utils/recurrence';
import { shiftDate, type PendingMove, type SelectedOccurrence } from '../../views/selection';

export interface RepeatItem {
  event: Event;
  /** The event's own date (see occurrenceDayKey) of the occurrence it was selected by, at local midnight. */
  day: Date;
}

interface UseEventActionsOptions {
  events: Event[];
  calendarsById: Record<string, Calendar>;
  defaultCalendarId: string;
  saveEvent: (event: Event) => void;
  saveEvents: (events: Event[]) => void;
  deleteEvent: (id: string) => void;
  deleteEvents: (ids: string[]) => void;
  showToast: (options: ToastOptions) => void;
}

export function useEventActions({
  events,
  calendarsById,
  defaultCalendarId,
  saveEvent,
  saveEvents,
  deleteEvent,
  deleteEvents,
  showToast,
}: UseEventActionsOptions) {
  // Bulk delete waiting on answers for its repeating events (one sheet per event).
  const [repeatQueue, setRepeatQueue] = useState<{ plain: Event[]; repeating: RepeatItem[]; choices: RepeatDeleteChoice[] } | null>(
    null,
  );

  // Read when a move or delete is carried out. As a dependency it would give every page new handlers,
  // and so a redraw, after each edit.
  const latestEvents = useRef(events);
  useLayoutEffect(() => {
    latestEvents.current = events;
  }, [events]);

  /** Dropping a stamp on a tapped slot adds the event right away; the toast offers Undo. */
  const lastDrop = useRef('');
  const dropStamp = (template: EventTemplate, start: Date) => {
    const calendar = calendarsById[template.calendarId] ?? calendarsById[defaultCalendarId];
    if (!calendar) return;
    // Rapid repeat taps on the same slot would otherwise add a copy each.
    const key = `${template.id}@${start.getTime()}`;
    if (lastDrop.current === key) return;
    lastDrop.current = key;
    setTimeout(() => {
      if (lastDrop.current === key) lastDrop.current = '';
    }, 1500);
    const event = eventFromTemplate(template, start, calendar.id);
    saveEvent(event);
    showToast({
      icon: 'check',
      message: `Added ${template.title} · ${template.isAllDay ? format(start, 'EEE, MMM d') : format(start, 'EEE h:mm a')}`,
      actionLabel: 'Undo',
      onAction: () => deleteEvent(event.id),
    });
  };

  /**
   * Saves moves staged in selection mode (on Done, or when leaving the page). A one-off event just
   * moves. A moved occurrence of a repeating event is split off: the series skips that day and a
   * one-off copy is created at the new time; the whole series is moved from the event editor.
   * One Undo reverts everything.
   */
  const commitMoves = useCallback(
    (moves: PendingMove[]) => {
      const byId = new Map(latestEvents.current.map((e) => [e.id, e]));
      const originals = new Map<string, Event>();
      const changed = new Map<string, Event>();
      const created: Event[] = [];
      for (const { occurrence, delta } of moves) {
        const source = byId.get(occurrence.event.id);
        if (!source) continue;
        if (!originals.has(source.id)) originals.set(source.id, source);
        const startDate = shiftDate(occurrence.start, delta).toISOString();
        const endDate = shiftDate(occurrence.end, delta).toISOString();
        if (source.recurrenceRule) {
          const series = changed.get(source.id) ?? source;
          const skippedDates = [...new Set([...(series.skippedDates ?? []), occurrenceDayKey(source, occurrence.start)])].sort();
          changed.set(source.id, { ...series, skippedDates });
          created.push({ ...source, id: newId(), recurrenceRule: undefined, pauseWindows: [], skippedDates: [], startDate, endDate });
        } else {
          changed.set(source.id, { ...source, startDate, endDate });
        }
      }
      if (!changed.size) return;
      saveEvents([...changed.values(), ...created]);
      const n = moves.length;
      showToast({
        icon: 'check',
        message: `Moved ${n} event${n === 1 ? '' : 's'}${created.length ? ` · ${created.length} split from a series` : ''}`,
        actionLabel: 'Undo',
        onAction: () => {
          if (created.length) deleteEvents(created.map((e) => e.id));
          saveEvents([...originals.values()]);
        },
      });
    },
    [saveEvents, deleteEvents, showToast],
  );

  /**
   * Applies a bulk delete once every repeating event has an answer. "Only this" skips that day in the
   * series, "this and following" ends it the day before (or deletes it from its first day). One
   * Undo restores everything exactly as it was.
   */
  const applyDeletion = useCallback(
    (plain: Event[], repeating: RepeatItem[], choices: RepeatDeleteChoice[]) => {
      const originals: Event[] = [...plain];
      const deleteIds = plain.map((e) => e.id);
      const updates = new Map<string, Event>();
      let occurrencesRemoved = 0;
      let seriesEnded = 0;
      [...repeating.map((item, i) => ({ ...item, choice: choices[i] }))]
        .sort((a, b) => b.day.getTime() - a.day.getTime())
        .forEach(({ event: original, day, choice }) => {
        const event = updates.get(original.id) ?? original;
        if (!choice || choice === 'keep' || !event.recurrenceRule) return;
        originals.push(original);
        const firstDay = parseDayKey(occurrenceDayKey(event, parseTimestamp(event.startDate)));
        if (choice === 'all' || (choice === 'following' && day <= firstDay)) {
          deleteIds.push(event.id);
        } else if (choice === 'this') {
          const k = dayKey(day);
          updates.set(event.id, { ...event, skippedDates: [...new Set([...(event.skippedDates ?? []), k])].sort() });
          occurrencesRemoved++;
        } else {
          updates.set(event.id, { ...event, recurrenceRule: endRuleBefore(event.recurrenceRule, day) });
          seriesEnded++;
        }
      });
      if (!originals.length) return;
      if (deleteIds.length) deleteEvents(deleteIds);
      const updated = [...updates.values()].filter((e) => !deleteIds.includes(e.id));
      if (updated.length) saveEvents(updated);
      const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
      const parts = [
        deleteIds.length ? plural(deleteIds.length, 'event') : '',
        occurrencesRemoved ? plural(occurrencesRemoved, 'occurrence') : '',
        seriesEnded ? `${seriesEnded === 1 ? 'a series' : `${seriesEnded} series`} from the selected day on` : '',
      ].filter(Boolean);
      showToast({ icon: 'check', message: `Deleted ${parts.join(', ')}`, actionLabel: 'Undo', onAction: () => saveEvents([...new Map(originals.map((e) => [e.id, e])).values()]) });
    },
    [deleteEvents, saveEvents, showToast],
  );

  /** Bulk delete from the selection toolbar. Repeating events ask first, one sheet each. */
  const removeEvents = useCallback(
    (picked: SelectedOccurrence[]) => {
      const plain: Event[] = [];
      const repeating: RepeatItem[] = [];
      for (const p of picked) {
        const event = latestEvents.current.find((e) => e.id === p.eventId);
        if (!event) continue;
        if (event.recurrenceRule) repeating.push({ event, day: parseDayKey(occurrenceDayKey(event, p.occurrenceStart)) });
        else plain.push(event);
      }
      if (repeating.length) setRepeatQueue({ plain, repeating, choices: [] });
      else applyDeletion(plain, [], []);
    },
    [applyDeletion],
  );

  const answerRepeat = (choice: RepeatDeleteChoice) => {
    if (!repeatQueue) return;
    const choices = [...repeatQueue.choices, choice];
    if (choices.length < repeatQueue.repeating.length) {
      setRepeatQueue({ ...repeatQueue, choices });
      return;
    }
    setRepeatQueue(null);
    applyDeletion(repeatQueue.plain, repeatQueue.repeating, choices);
  };
  const currentRepeat = repeatQueue ? (repeatQueue.repeating[repeatQueue.choices.length] ?? null) : null;

  return {
    dropStamp,
    commitMoves,
    removeEvents,
    repeatQueue,
    setRepeatQueue,
    answerRepeat,
    currentRepeat,
  };
}
