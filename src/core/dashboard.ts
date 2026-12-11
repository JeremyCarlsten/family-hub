import { DateTime } from 'luxon';
import type { ProviderEvent } from './calendar-provider';
import type { Calendar, Dashboard, Household, Member } from './store';
import { describeRightNow, describeWeather, type DailyForecast, type DashboardWeather } from './weather';

export const MAX_EVENTS_PER_GROUP = 6;
export const MAX_TITLE_LENGTH = 39;

export interface DashboardEvent {
  title: string;
  /** e.g. "4:00 PM – 4:45 PM"; null for all-day Events. */
  timeLabel: string | null;
  /** The Event already ended; shown de-emphasized. */
  past: boolean;
}

export interface DashboardGroup {
  label: string;
  color: string | null;
  events: DashboardEvent[];
  /** Events that did not fit. */
  moreCount: number;
}

/** Everything a rendering of a Dashboard needs, and nothing more. */
export interface DashboardContent {
  dateLabel: string;
  /** e.g. "Updated 9:00 AM", from the oldest Calendar feeding this Dashboard; null when it has none. */
  updatedLabel: string | null;
  /** The data is older than the Household's threshold. */
  stale: boolean;
  groups: DashboardGroup[];
  /** The forecast for the day shown; null without a location or a forecast for that day. */
  weather: DashboardWeather | null;
}

/** Calendars whose Events can appear on the Dashboard. */
export function contributingCalendars<T extends { members: Calendar['members'] }>(dashboard: Dashboard, calendars: T[]): T[] {
  return calendars.filter((c) => c.members === 'everyone' || c.members.some((id) => dashboard.memberIds.includes(id)));
}

export interface DashboardInputs {
  household: Household;
  dashboard: Dashboard;
  members: Member[];
  calendars: { calendar: Calendar; events: ProviderEvent[] }[];
  /** The Household's latest forecast, if any. */
  weather?: DailyForecast[] | null;
  now: Date;
}

interface Occurrence {
  title: string;
  allDay: boolean;
  start: DateTime;
  end: DateTime;
}

/** Interpret a provider Event in the Household's zone. All-day dates are calendar dates, never shifted. */
function toOccurrence(e: ProviderEvent, zone: string): Occurrence {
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

function toGroup(label: string, color: string | null, occurrences: Occurrence[], day: { start: DateTime; end: DateTime; now: DateTime }): DashboardGroup {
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
function shownDay(nowLocal: DateTime, showTomorrowFrom: string | null) {
  const today = nowLocal.startOf('day');
  if (showTomorrowFrom) {
    const [hour, minute] = showTomorrowFrom.split(':').map(Number);
    if (nowLocal >= today.set({ hour, minute })) return { start: today.plus({ days: 1 }), tomorrow: true };
  }
  return { start: today, tomorrow: false };
}

export function buildDashboard({ household, dashboard, members, calendars, weather, now }: DashboardInputs): DashboardContent {
  const zone = household.timeZone;
  const nowLocal = DateTime.fromJSDate(now, { zone });
  const { start: dayStart, tomorrow } = shownDay(nowLocal, household.showTomorrowFrom);
  const dayEnd = dayStart.plus({ days: 1 });
  const day = { start: dayStart, end: dayEnd, now: nowLocal };

  const todays = calendars.map(({ calendar, events }) => ({
    calendar,
    occurrences: events
      .filter((e) => e.status !== 'cancelled')
      .map((e) => toOccurrence(e, zone))
      .filter((o) => o.start < dayEnd && o.end > dayStart),
  }));

  const shown = dashboard.memberIds
    .map((id) => members.find((m) => m.id === id))
    .filter((m): m is Member => Boolean(m));

  const groups = shown.map((member) =>
    toGroup(
      member.displayName,
      member.color,
      todays.filter(({ calendar }) => calendar.members !== 'everyone' && calendar.members.includes(member.id)).flatMap((c) => c.occurrences),
      day,
    ),
  );

  const everyone = todays.filter(({ calendar }) => calendar.members === 'everyone').flatMap((c) => c.occurrences);
  if (everyone.length) groups.push(toGroup('Everyone', null, everyone, day));

  const syncTimes = contributingCalendars(dashboard, calendars.map((c) => c.calendar)).map((c) => c.lastSyncedAt);
  let updatedLabel: string | null = null;
  let stale = false;
  if (syncTimes.length) {
    if (syncTimes.some((t) => t === null)) {
      updatedLabel = 'Waiting for first update';
      stale = true;
    } else {
      const oldest = DateTime.fromJSDate(new Date(Math.min(...syncTimes.map((t) => t!.getTime()))), { zone });
      updatedLabel = `Updated ${oldest.toFormat('h:mm a')}`;
      stale = nowLocal.diff(oldest, 'minutes').minutes > household.staleAfterMinutes;
    }
  }

  // "Tomorrow, Thu Dec 10" stays on one line on a portrait Kindle; the full date would wrap.
  const date = tomorrow ? `Tomorrow, ${dayStart.toFormat('ccc LLL d')}` : dayStart.toFormat('cccc, LLLL d');
  const forecast = weather?.find((d) => d.date === dayStart.toISODate());
  const unit = household.temperatureUnit;
  const rightNow =
    forecast && dashboard.weatherStyle === 'right-now'
      ? describeRightNow(forecast, weather?.find((d) => d.date === nowLocal.toISODate()), nowLocal.hour, unit, tomorrow)
      : null;
  return {
    dateLabel: date,
    updatedLabel,
    stale,
    groups,
    // Right now falls back to the Forecast when there's no reading for this hour, rather than a half-empty corner.
    weather: dashboard.weatherStyle === 'off' || !forecast ? null : (rightNow ?? describeWeather(forecast, unit)),
  };
}
