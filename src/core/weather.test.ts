import { describe, expect, it } from 'vitest';
import { createTestHub, poll, pollDashboardHtml, converted, widget } from './test-support';
import type { DailyForecast } from './weather';

const springfield = { name: 'Springfield', latitude: 39.8, longitude: -89.65 };
const forecast: DailyForecast[] = [
  { date: '2026-12-08', highC: 11.1, lowC: 3.3, precipitationChance: 60, condition: 'Showers', icon: 'rain', windKph: 19.3 },
  { date: '2026-12-09', highC: -1, lowC: -8, precipitationChance: 10, condition: 'Clear', icon: 'clear', windKph: 8 },
];

// Default clock: 2026-12-08 15:00 UTC = Tuesday 9:00 AM in America/Chicago.
async function household(opts: { at?: string; location?: typeof springfield | null; unit?: 'fahrenheit' | 'celsius' } = {}) {
  const t = createTestHub(opts.at);
  const household = await t.hub.households.create({
    name: 'The Testers',
    timeZone: 'America/Chicago',
    weatherLocation: opts.location === undefined ? springfield : opts.location,
    ...(opts.unit && { temperatureUnit: opts.unit }),
  });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets: converted([sam.id]) });
  const { credential } = await t.hub.devices.create(household.id, { dashboardId: dashboard.id, width: 758, height: 1024, orientation: 'portrait' });
  t.weather.setForecast(forecast);
  const view = async () => (await pollDashboardHtml(t.hub, credential)).text;
  /** Poll once so the background weather refresh runs, then view the Dashboard. */
  const viewAfterRefresh = async () => {
    await poll(t.hub, credential);
    await t.settle();
    return view();
  };
  return { ...t, household, credential, view, viewAfterRefresh };
}

describe('Weather', () => {
  it("shows the day's high, low, conditions and chance of rain, in °F unless the Household chooses °C", async () => {
    const text = await (await household()).viewAfterRefresh();
    expect(text).toContain('52° / 38°');
    expect(text).toContain('Showers');
    expect(text).toContain('60% rain');
  });

  it('uses °C when the Household chooses it', async () => {
    const text = await (await household({ unit: 'celsius' })).viewAfterRefresh();
    expect(text).toContain('11° / 3°');
  });

  it("shows the day's strongest wind, in mph alongside °F and km/h alongside °C", async () => {
    expect(await (await household()).viewAfterRefresh()).toContain('Wind 12 mph');
    expect(await (await household({ unit: 'celsius' })).viewAfterRefresh()).toContain('Wind 19 km/h');
  });

  it('still shows a forecast saved before wind was recorded, without the wind', async () => {
    const t = await household();
    t.weather.setForecast([{ date: '2026-12-08', highC: 11.1, lowC: 3.3, precipitationChance: 60, condition: 'Showers' }]);
    const text = await t.viewAfterRefresh();
    expect(text).toContain('52° / 38°');
    expect(text).not.toContain('Wind');
  });

  it("shows tomorrow's forecast once the Dashboard switches to tomorrow", async () => {
    const text = await (await household({ at: '2026-12-09T01:30:00Z' })).viewAfterRefresh(); // 7:30 PM Tuesday
    expect(text).toContain('30° / 18°');
    expect(text).toContain('Clear');
    expect(text).not.toContain('Showers');
  });

  it('shows no weather, and asks no one for it, until the Household sets a location', async () => {
    const t = await household({ location: null });
    const text = await t.viewAfterRefresh();
    expect(text).not.toContain('°');
    expect(t.weather.fetchCount).toBe(0);
  });

  it('fetches the forecast in the background, so the Device never waits, and asks it back soon', async () => {
    const t = await household();
    const res = await poll(t.hub, t.credential);
    expect(((await res.json()) as { refresh_rate: number }).refresh_rate).toBe(60);
    expect(t.weather.fetchCount).toBe(0);
    await t.settle();
    expect(t.weather.fetchCount).toBe(1);
    expect(await t.view()).toContain('Showers');
  });

  it('refreshes the forecast at most once an hour', async () => {
    const t = await household();
    await t.viewAfterRefresh();
    t.clock.advanceMinutes(59);
    await t.viewAfterRefresh();
    expect(t.weather.fetchCount).toBe(1);
    t.clock.advanceMinutes(2);
    await t.viewAfterRefresh();
    expect(t.weather.fetchCount).toBe(2);
  });

  it('keeps showing the last forecast when a refresh fails', async () => {
    const t = await household();
    await t.viewAfterRefresh();
    t.weather.fail();
    t.clock.advanceMinutes(61);
    const text = await t.viewAfterRefresh();
    expect(t.weather.fetchCount).toBe(2);
    expect(text).toContain('Showers');
  });

  it('leaves weather off a Dashboard without a weather Widget, and fetches none for it', async () => {
    const t = await household();
    const [dashboard] = await t.hub.dashboards.list(t.household.id);
    await t.hub.dashboards.update(t.household.id, dashboard.id, { widgets: [widget.date(), widget.everyoneDay()] });
    const text = await t.viewAfterRefresh();
    expect(text).not.toContain('°');
    expect(t.weather.fetchCount).toBe(0);
  });

  it('starts a new Dashboard with the date, the weather in the Forecast Weather Style, and Everyone', async () => {
    const t = await household();
    t.calendars.setEvents('gcal:family', [
      { id: 'a', title: 'Family dinner', start: { dateTime: '2026-12-08T18:00:00-06:00' }, end: { dateTime: '2026-12-08T19:00:00-06:00' } },
    ]);
    await t.hub.calendars.connect(t.household.id, { providerRef: 'gcal:family', name: 'Family', memberIds: 'everyone' });
    const kitchen = await t.hub.dashboards.create(t.household.id, { name: 'Kitchen' });
    const { credential } = await t.hub.devices.create(t.household.id, { dashboardId: kitchen.id, width: 758, height: 1024, orientation: 'portrait' });
    await poll(t.hub, credential);
    await t.settle();
    const text = (await pollDashboardHtml(t.hub, credential)).text;
    expect(text).toMatch(/^Family Hub\nTuesday, December 8\nUpdated 9:00 AM\n52° \/ 38°\nShowers · 60% rain\nWind 12 mph\nEveryone\n6:00 PM – 7:00 PM Family dinner$/);
  });

  it("never shows one place's forecast for another after the location changes", async () => {
    const t = await household();
    await t.viewAfterRefresh();
    await t.hub.households.update(t.household.id, { weatherLocation: { name: 'Shelbyville', latitude: 39.4, longitude: -88.8 } });
    t.weather.fail();
    expect(await t.viewAfterRefresh()).not.toContain('Showers');
  });

  describe('Right now', () => {
    /** Tuesday's hours, midnight first: 5 °C feeling like 1 °C at 9 AM, warming a degree an hour, feeling 4° colder. */
    const tuesdayHours = Array.from({ length: 24 }, (_, hour) => ({ hour, tempC: hour - 4, feelsLikeC: hour - 8 }));
    const withHours = (hours = tuesdayHours): DailyForecast[] => [{ ...forecast[0], hours }, forecast[1]];

    async function rightNow(opts: Parameters<typeof household>[0] = {}, days = withHours()) {
      const t = await household(opts);
      t.weather.setForecast(days);
      const [dashboard] = await t.hub.dashboards.list(t.household.id);
      await t.hub.dashboards.update(t.household.id, dashboard.id, { widgets: converted([], 'right-now') });
      return t;
    }

    it("shows the temperature and feels-like at this hour, with the day's high and chance of rain", async () => {
      const text = await (await rightNow()).viewAfterRefresh();
      expect(text).toContain('41°'); // 5 °C
      expect(text).toContain('Feels 34°'); // 1 °C
      expect(text).toContain('High 52°');
      expect(text).toContain('60% rain');
    });

    it('leaves out the low, the conditions and the wind', async () => {
      const text = await (await rightNow()).viewAfterRefresh();
      expect(text).not.toContain('/ 38°');
      expect(text).not.toContain('Showers');
      expect(text).not.toContain('Wind');
    });

    it('moves with the clock, without fetching again', async () => {
      const t = await rightNow();
      await t.viewAfterRefresh();
      t.clock.advanceMinutes(55); // 9:55 AM: still the 9 AM reading
      expect(await t.view()).toContain('41°');
      t.clock.advanceMinutes(10); // 10:05 AM
      expect(await t.view()).toContain('43°'); // 6 °C
      expect(t.weather.fetchCount).toBe(1);
    });

    it('shows feels-like only when it differs by more than 2°', async () => {
      const close = tuesdayHours.map((h) => ({ ...h, feelsLikeC: h.tempC - 1 })); // 41° feels 39°
      const text = await (await rightNow({}, withHours(close))).viewAfterRefresh();
      expect(text).toContain('41°');
      expect(text).not.toContain('Feels');
    });

    it("keeps showing now in the evening, beside tomorrow's high", async () => {
      const text = await (await rightNow({ at: '2026-12-09T01:30:00Z' })).viewAfterRefresh(); // 7:30 PM Tuesday
      expect(text).toContain('59°'); // 7 PM: 15 °C
      expect(text).toContain('Tomorrow high 30°');
      expect(text).not.toContain('60% rain');
      expect(text).toContain('10% rain');
    });

    it('falls back to the Forecast when there is no reading for this hour', async () => {
      const text = await (await rightNow({}, forecast)).viewAfterRefresh();
      expect(text).toContain('52° / 38°');
      expect(text).toContain('Showers');
      expect(text).not.toContain('High 52°');
    });
  });
});
