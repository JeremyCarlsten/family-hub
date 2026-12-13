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
};

/** The Widgets an existing Dashboard converts to: Date, Weather, each chosen Member's day, then Everyone's day. */
export const converted = (memberIds: string[], weatherStyle: WeatherStyle | null = 'forecast'): WidgetInput[] => [
  widget.date(),
  ...(weatherStyle ? [widget.weather(weatherStyle)] : []),
  ...memberIds.map(widget.memberDay),
  widget.everyoneDay(),
];
