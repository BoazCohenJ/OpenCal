// English-only entry point: the package root also bundles 13 other languages' parsers.
import * as chrono from 'chrono-node/en';
import type { ParsedComponents } from 'chrono-node';
import { addHours, endOfDay, isSameDay, startOfDay } from 'date-fns';

export interface ParsedEventText {
  title: string;
  location?: string;
  start?: Date;
  end?: Date;
  isAllDay: boolean;
  /** The fragment chrono recognised as a date/time, for display. */
  dateText?: string;
}

const LEADING = /^(?:(?:on|at|from|for)\b|@|[-–,])\s*/i;
const TRAILING = /\s*(?:\b(?:on|at|from|for)|@|[-–,])$/i;

function tidy(text: string): string {
  let t = text.replace(/\s+/g, ' ').trim();
  let prev = '';
  while (prev !== t) {
    prev = t;
    t = t.replace(LEADING, '').replace(TRAILING, '').trim();
  }
  return t;
}

/**
 * "lunch with John Fri 1pm at Cafe X" → { title: 'Lunch with John', start: Fri 13:00, location: 'Cafe X' }
 * chrono-node extracts the date/time; title and location come from the unconsumed text.
 * `day`: the day on screen, which a time on its own ("Dentist 7pm") belongs to.
 */
export function parseEventText(text: string, reference: Date = new Date(), day?: Date): ParsedEventText {
  const input = text.trim();
  if (!input) return { title: '', isAllDay: false };

  // Prefer the most specific match (explicit dates/times, ranges) over bare words like "night".
  const PARTS = ['year', 'month', 'day', 'weekday', 'hour', 'minute'] as const;
  const certain = (c: ParsedComponents) => PARTS.filter((p) => c.isCertain(p)).length;
  const specificity = (r: chrono.ParsedResult) => certain(r.start) + (r.end ? certain(r.end) : 0);
  const result = chrono
    .parse(input, reference, { forwardDate: true })
    .reduce<chrono.ParsedResult | undefined>(
      (best, r) => (!best || specificity(r) > specificity(best) ? r : best),
      undefined,
    );
  let remainder = input;
  let start: Date | undefined;
  let end: Date | undefined;
  let isAllDay = false;
  let dateText: string | undefined;

  if (result) {
    dateText = result.text;
    remainder = `${input.slice(0, result.index)} ${input.slice(result.index + result.text.length)}`;
    isAllDay = !result.start.isCertain('hour');
    start = result.start.date();
    end = result.end ? result.end.date() : undefined;
    if (isAllDay) {
      start = startOfDay(start);
      end = endOfDay(end && end > start ? end : start);
    } else if (!end || end <= start) {
      end = addHours(start, 1);
    }
    // On today, chrono's own choice stands: a time that has passed means tomorrow.
    const dated = (['year', 'month', 'day', 'weekday'] as const).some((p) => result.start.isCertain(p)) || /\bthis\b/i.test(result.text);
    if (day && !dated && !isSameDay(day, reference)) {
      const length = end.getTime() - start.getTime();
      const moved = new Date(day);
      moved.setHours(start.getHours(), start.getMinutes(), 0, 0);
      start = moved;
      end = isAllDay ? endOfDay(moved) : new Date(moved.getTime() + length);
    }
  }

  let location: string | undefined;
  const loc = remainder.match(/(?:^|\s)(?:at|@)\s+(.+)$/i);
  if (loc && loc.index !== undefined) {
    const candidate = tidy(loc[1] ?? '');
    if (candidate) {
      location = candidate;
      remainder = remainder.slice(0, loc.index);
    }
  }

  const raw = tidy(remainder);
  const title = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : '';
  return { title, location, start, end, isAllDay, dateText };
}
