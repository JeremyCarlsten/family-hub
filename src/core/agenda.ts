import { DateTime } from 'luxon';
import type { ProviderEvent } from './calendar-provider';

export const MAX_EVENTS_PER_GROUP = 6;
export const MAX_TITLE_LENGTH = 39;

export interface DashboardEvent {
  title: string;
  /** e.g. "4:00 PM – 4:45 PM"; null for all-day Events. */
  timeLabel: string | null;
  /** The Event already ended; shown de-emphasized. */
  past: boolean;
}

/** One day's agenda under a heading: a Member's day or Everyone's day. */
export interface DashboardGroup {
  label: string;
  color: string | null;
  events: DashboardEvent[];
  /** Events that did not fit. */
  moreCount: number;
}

/** An Event as it falls in the Household's zone. */
export interface Occurrence {
  title: string;
  allDay: boolean;
  start: DateTime;
  end: DateTime;
}

/** Interpret a provider Event in the Household's zone. All-day dates are calendar dates, never shifted. */
export function toOccurrence(e: ProviderEvent, zone: string): Occurrence {
  const title = e.visibility === 'private' ? 'Busy' : e.title;
  if ('date' in e.start && 'date' in e.end) {
    return {
      title,
      allDay: true,
      start: DateTime.fromISO(e.start.date, { zone }),
      end: DateTime.fromISO(e.end.date, { zone }),
    };
  }
  const start = DateTime.fromISO((e.start as { dateTime: string }).dateTime, { zone });
  const end = DateTime.fromISO((e.end as { dateTime: string }).dateTime, { zone });
  return { title, allDay: false, start, end };
}

const shorten = (title: string) => (title.length > MAX_TITLE_LENGTH ? `${title.slice(0, MAX_TITLE_LENGTH - 1)}…` : title);

/** How an Event reads on today's Dashboard, given where it falls relative to today. */
function describe(o: Occurrence, dayStart: DateTime, dayEnd: DateTime, now: DateTime): DashboardEvent & { sortKey: number; allDayToday: boolean } {
  const startedBefore = o.start < dayStart;
  const endsAfter = o.end > dayEnd;
  const allDayToday = o.allDay || (startedBefore && endsAfter);
  const timeLabel = allDayToday
    ? null
    : startedBefore
      ? `Until ${o.end.toFormat('h:mm a')}`
      : `${o.start.toFormat('h:mm a')} – ${o.end.toFormat('h:mm a')}`;
  return {
    title: shorten(o.title),
    timeLabel,
    past: !allDayToday && o.end <= now,
    sortKey: Math.max(o.start.toMillis(), dayStart.toMillis()),
    allDayToday,
  };
}

export function toGroup(label: string, color: string | null, occurrences: Occurrence[], day: { start: DateTime; end: DateTime; now: DateTime }): DashboardGroup {
  const unique = new Map<string, Occurrence>();
  for (const o of occurrences) unique.set(`${o.allDay}|${o.start.toMillis()}|${o.end.toMillis()}|${o.title}`, o);
  const events = [...unique.values()]
    .map((o) => describe(o, day.start, day.end, day.now))
    .sort((a, b) => Number(b.allDayToday) - Number(a.allDayToday) || a.sortKey - b.sortKey || a.title.localeCompare(b.title))
    .map(({ title, timeLabel, past }) => ({ title, timeLabel, past }));
  return {
    label,
    color,
    events: events.slice(0, MAX_EVENTS_PER_GROUP),
    moreCount: Math.max(0, events.length - MAX_EVENTS_PER_GROUP),
  };
}

/** The day a Dashboard shows: today, or tomorrow once the Household's evening switch time has passed. */
export function shownDay(nowLocal: DateTime, showTomorrowFrom: string | null) {
  const today = nowLocal.startOf('day');
  if (showTomorrowFrom) {
    const [hour, minute] = showTomorrowFrom.split(':').map(Number);
    if (nowLocal >= today.set({ hour, minute })) return { start: today.plus({ days: 1 }), tomorrow: true };
  }
  return { start: today, tomorrow: false };
}
