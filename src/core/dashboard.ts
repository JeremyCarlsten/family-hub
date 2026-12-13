import { DateTime } from 'luxon';
import type { ProviderEvent } from './calendar-provider';
import { shownDay, toOccurrence, type Occurrence } from './agenda';
import type { Calendar, Dashboard, Household, Member } from './store';
import type { DailyForecast } from './weather';
import { kindOf } from './widgets/registry';
import type { LoadContext, WidgetWidth } from './widgets/widget';

/** A Widget with what it loaded for the shown day; `data` is plain JSON its kind knows how to draw. */
export interface LoadedWidget {
  kind: string;
  width: WidgetWidth;
  data: unknown;
}

/** Everything a rendering of a Dashboard needs, and nothing more. */
export interface DashboardContent {
  /** e.g. "Updated 9:00 AM", from the oldest Calendar feeding this Dashboard; null when it has none. */
  updatedLabel: string | null;
  /** The data is older than the Household's threshold. */
  stale: boolean;
  /** The Widgets with something to show, in the Dashboard's order. */
  widgets: LoadedWidget[];
}

/** Where a Dashboard's Widgets get their data. Each is read only if a Widget asks for it. */
export interface DashboardSources {
  household: Household;
  dashboard: Dashboard;
  members: Member[];
  calendars: Calendar[];
  events(calendarId: string): Promise<ProviderEvent[]>;
  weather(): Promise<DailyForecast[] | null>;
  now: Date;
}

const memo = <T>(load: () => Promise<T>) => {
  let pending: Promise<T> | undefined;
  return () => (pending ??= load());
};

/**
 * Load each of the Dashboard's Widgets through its kind. Also returns the Calendars the Widgets drew on,
 * so the caller knows which ones feed this Dashboard. A stored Widget whose kind or settings are no
 * longer valid is left out rather than breaking the Device's picture.
 */
export async function buildDashboard(sources: DashboardSources): Promise<{ content: DashboardContent; calendars: Calendar[] }> {
  const { household, dashboard, now } = sources;
  const zone = household.timeZone;
  const nowLocal = DateTime.fromJSDate(now, { zone });
  const { start, tomorrow } = shownDay(nowLocal, household.showTomorrowFrom);
  const day = { start, end: start.plus({ days: 1 }), now: nowLocal, tomorrow };

  const used = new Set<Calendar>();
  const occurrencesOf = new Map<string, () => Promise<Occurrence[]>>();
  for (const calendar of sources.calendars) {
    occurrencesOf.set(
      calendar.id,
      memo(async () =>
        (await sources.events(calendar.id))
          .filter((e) => e.status !== 'cancelled')
          .map((e) => toOccurrence(e, zone))
          .filter((o) => o.start < day.end && o.end > day.start),
      ),
    );
  }

  const ctx: LoadContext = {
    household,
    day,
    members: sources.members,
    async occurrencesFor(audience) {
      const mapped = sources.calendars.filter((c) => (audience === 'everyone' ? c.members === 'everyone' : c.members !== 'everyone' && c.members.includes(audience)));
      mapped.forEach((c) => used.add(c));
      return (await Promise.all(mapped.map((c) => occurrencesOf.get(c.id)!()))).flat();
    },
    weather: memo(sources.weather),
  };

  const loaded = await Promise.all(
    dashboard.widgets.map(async (w): Promise<LoadedWidget | null> => {
      const kind = kindOf(w.kind);
      if (!kind) return null;
      let settings;
      try {
        settings = kind.check(w.settings);
      } catch {
        return null;
      }
      const data = await kind.load(settings, ctx);
      return data === null ? null : { kind: w.kind, width: w.width, data };
    }),
  );

  const calendars = sources.calendars.filter((c) => used.has(c));
  return { content: { ...freshness(calendars, household, nowLocal), widgets: loaded.filter((w): w is LoadedWidget => w !== null) }, calendars };
}

/** How fresh the Dashboard's data is, judged by the oldest Calendar feeding it. */
function freshness(calendars: Calendar[], household: Household, nowLocal: DateTime) {
  const syncTimes = calendars.map((c) => c.lastSyncedAt);
  if (!syncTimes.length) return { updatedLabel: null, stale: false };
  if (syncTimes.some((t) => t === null)) return { updatedLabel: 'Waiting for first update', stale: true };
  const oldest = DateTime.fromJSDate(new Date(Math.min(...syncTimes.map((t) => t!.getTime()))), { zone: household.timeZone });
  return { updatedLabel: `Updated ${oldest.toFormat('h:mm a')}`, stale: nowLocal.diff(oldest, 'minutes').minutes > household.staleAfterMinutes };
}
