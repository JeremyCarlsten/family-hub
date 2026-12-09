import { describe, expect, it } from 'vitest';
import { createTestHub, poll, pollDashboardHtml } from './test-support';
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
  const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', memberIds: [sam.id] });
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

  it('leaves weather off a Dashboard whose Guardian turned it off, and fetches none for it', async () => {
    const t = await household();
    const [dashboard] = await t.hub.dashboards.list(t.household.id);
    await t.hub.dashboards.update(t.household.id, dashboard.id, { showWeather: false });
    const text = await t.viewAfterRefresh();
    expect(text).not.toContain('°');
    expect(t.weather.fetchCount).toBe(0);
  });

  it('shows weather on new Dashboards', async () => {
    const t = await household();
    expect((await t.hub.dashboards.list(t.household.id))[0].showWeather).toBe(true);
  });

  it("never shows one place's forecast for another after the location changes", async () => {
    const t = await household();
    await t.viewAfterRefresh();
    await t.hub.households.update(t.household.id, { weatherLocation: { name: 'Shelbyville', latitude: 39.4, longitude: -88.8 } });
    t.weather.fail();
    expect(await t.viewAfterRefresh()).not.toContain('Showers');
  });
});
