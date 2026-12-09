import { DateTime } from 'luxon';
import type { QuietHours } from './store';

/** How soon to ask a Device back after a poll that started a Calendar refresh, so the new data shows promptly. */
const AFTER_REFRESH_SECONDS = 60;

/**
 * When a Device should poll next. During the Household's quiet hours it sleeps until they end;
 * otherwise it polls at its own interval, or sooner when this poll started a Calendar refresh.
 */
export function nextPollSeconds(p: {
  now: Date;
  timeZone: string;
  quietHours: QuietHours | null;
  intervalSeconds: number;
  refreshing: boolean;
}): number {
  const quietEnd = p.quietHours && endOfQuietHours(p.quietHours, DateTime.fromJSDate(p.now, { zone: p.timeZone }));
  if (quietEnd) return Math.max(p.intervalSeconds, Math.round(quietEnd.diff(DateTime.fromJSDate(p.now), 'seconds').seconds));
  return p.refreshing ? Math.min(p.intervalSeconds, AFTER_REFRESH_SECONDS) : p.intervalSeconds;
}

/** If `now` falls in quiet hours, the moment they end; otherwise null. */
function endOfQuietHours({ start, end }: QuietHours, now: DateTime): DateTime | null {
  const at = (day: DateTime, hhmm: string) => {
    const [hour, minute] = hhmm.split(':').map(Number);
    return day.set({ hour, minute, second: 0, millisecond: 0 });
  };
  const today = now.startOf('day');
  const startToday = at(today, start);
  const endToday = at(today, end);
  if (startToday.equals(endToday)) return null;
  if (startToday < endToday) return now >= startToday && now < endToday ? endToday : null;
  // Spans midnight: quiet from start until midnight, and from midnight until end.
  if (now < endToday) return endToday;
  if (now >= startToday) return at(today.plus({ days: 1 }), end);
  return null;
}
