import { createHub, type Hub } from './hub';
import { createMemoryStore } from './memory-store';
import type { CalendarProvider, ProviderEvent } from './calendar-provider';
import type { DailyForecast, WeatherProvider, WeatherStyle } from './weather';
import type { WidgetInput } from './widgets/widget';

/** A calendar provider whose Events the test controls, and which can be told to fail. */
export class FakeCalendarProvider implements CalendarProvider {
  private events = new Map<string, ProviderEvent[]>();
  private failing = new Set<string>();
  fetchCount = 0;

  setEvents(calendarRef: string, events: ProviderEvent[]) {
    this.events.set(calendarRef, events);
  }

  fail(calendarRef: string) {
    this.failing.add(calendarRef);
  }

  recover(calendarRef: string) {
    this.failing.delete(calendarRef);
  }

  async listEvents(calendarRef: string): Promise<ProviderEvent[]> {
    this.fetchCount++;
    if (this.failing.has(calendarRef)) throw new Error('provider unavailable');
    return this.events.get(calendarRef) ?? [];
  }
}

/** A weather provider whose forecast the test controls, and which can be told to fail. */
export class FakeWeatherProvider implements WeatherProvider {
  private days: DailyForecast[] = [];
  private failing = false;
  fetchCount = 0;

  setForecast(days: DailyForecast[]) {
    this.days = days;
  }

  fail() {
    this.failing = true;
  }

  async dailyForecast(): Promise<DailyForecast[]> {
    this.fetchCount++;
    if (this.failing) throw new Error('weather unavailable');
    return this.days;
  }
}

export class FixedClock {
  constructor(private instant: Date) {}
  now = () => this.instant;
  set(iso: string) {
    this.instant = new Date(iso);
  }
  advanceMinutes(minutes: number) {
    this.instant = new Date(this.instant.getTime() + minutes * 60_000);
  }
}

export function createTestHub(startIso = '2026-12-08T15:00:00Z') {
  const clock = new FixedClock(new Date(startIso));
  const calendars = new FakeCalendarProvider();
  const weather = new FakeWeatherProvider();
  const deferred: (() => Promise<unknown>)[] = [];
  const hub: Hub = createHub({
    store: createMemoryStore(),
    clock,
    calendarProvider: calendars,
    weatherProvider: weather,
    renderSecret: 'test-render-secret',
    defer: (work) => {
      deferred.push(work);
    },
  });
  return {
    hub,
    clock,
    calendars,
    weather,
    /** Wait for background work (lazy Calendar and weather refreshes) scheduled after responses. */
    settle: async () => {
      while (deferred.length) await deferred.shift()!();
    },
  };
}

/** What a Device sees: poll the display endpoint, then fetch the rendering it points to. */
export async function poll(hub: Hub, credential: string | null) {
  const headers: Record<string, string> = credential ? { 'Access-Token': credential } : {};
  return hub.handle(new Request('https://hub.test/api/display', { headers }));
}

export async function pollDashboardHtml(hub: Hub, credential: string) {
  const res = await poll(hub, credential);
  if (res.status !== 200) throw new Error(`display returned ${res.status}`);
  const body = (await res.json()) as { html_url: string };
  const html = await (await hub.handle(new Request(body.html_url))).text();
  return { html, text: visibleText(html) };
}

/** Collapse rendered HTML to its visible text, one block per line, for readable assertions. */
export function visibleText(html: string): string {
  return html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/<\/(title|div|section|li|h1|h2|h3|p|header|footer|ul)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/** Widgets as a Guardian would save them. */
export const widget = {
  date: (): WidgetInput => ({ kind: 'date' }),
  weather: (weatherStyle: WeatherStyle = 'forecast'): WidgetInput => ({ kind: 'weather', settings: { weatherStyle } }),
  memberDay: (memberId: string): WidgetInput => ({ kind: 'member-day', settings: { memberId } }),
  everyoneDay: (): WidgetInput => ({ kind: 'everyone-day' }),
  note: (text: string, showUntil: string | null = null): WidgetInput => ({ kind: 'note', settings: { text, showUntil } }),
};

/** The Widgets an existing Dashboard converts to: Date, Weather, each chosen Member's day, then Everyone's day. */
export const converted = (memberIds: string[], weatherStyle: WeatherStyle | null = 'forecast'): WidgetInput[] => [
  widget.date(),
  ...(weatherStyle ? [widget.weather(weatherStyle)] : []),
  ...memberIds.map(widget.memberDay),
  widget.everyoneDay(),
];

/**
 * Where each heading (the date line and each day's name) sits in a rendering: the chain of
 * `data-place` containers around it, numbered in order, e.g. ['column 1'] or ['pair 0', 'half 1'].
 */
export function placesOf(html: string): { heading: string; place: string[] }[] {
  const out: { heading: string; place: string[] }[] = [];
  const stack: { tag: string; place: string | null }[] = [];
  const counts = new Map<string, number>();
  let heading: string | null = null;
  for (const token of html.match(/<[^>]+>|[^<]+/g) ?? []) {
    const open = token.match(/^<([a-z0-9]+)([^>]*)>$/i);
    const close = token.match(/^<\/([a-z0-9]+)>$/i);
    if (open && !open[2].endsWith('/')) {
      const name = open[2].match(/data-place="([^"]+)"/)?.[1] ?? null;
      let place: string | null = null;
      if (name) {
        // Halves count within their pair, columns and pairs across the page.
        const parent = stack.filter((s) => s.place).at(-1)?.place ?? '';
        const key = name === 'half' ? `${parent}/half` : name;
        const n = counts.get(key) ?? 0;
        counts.set(key, n + 1);
        place = `${name} ${n}`;
      }
      stack.push({ tag: open[1], place });
      if (open[1] === 'h1' || open[1] === 'h2') heading = '';
    } else if (close) {
      if (close[1] === 'h1' || close[1] === 'h2') {
        out.push({ heading: heading ?? '', place: stack.map((s) => s.place).filter((p): p is string => p !== null) });
        heading = null;
      }
      stack.pop();
    } else if (heading !== null && !token.startsWith('<')) {
      heading += token;
    }
  }
  return out;
}
