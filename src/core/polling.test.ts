import { describe, expect, it } from 'vitest';
import { createTestHub, poll, converted } from './test-support';

type QuietHours = { start: string; end: string } | null;

// Times below are in America/Chicago (UTC−6 in winter, UTC−5 in summer).
async function setup(opts: { at: string; quietHours?: QuietHours }) {
  const t = createTestHub(opts.at);
  const household = await t.hub.households.create({
    name: 'The Testers',
    timeZone: 'America/Chicago',
    ...(opts.quietHours !== undefined && { quietHours: opts.quietHours }),
  });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets: converted([sam.id]) });
  const { credential } = await t.hub.devices.create(household.id, {
    dashboardId: dashboard.id,
    width: 758,
    height: 1024,
    orientation: 'portrait',
    pollIntervalSeconds: 300,
  });
  t.calendars.setEvents('gcal:sam', []);
  await t.hub.calendars.connect(household.id, { providerRef: 'gcal:sam', name: 'Sam', memberIds: [sam.id] });
  await t.settle();
  const refreshRate = async () => ((await (await poll(t.hub, credential)).json()) as { refresh_rate: number }).refresh_rate;
  return { ...t, household, refreshRate };
}

describe('Polling', () => {
  it('polls at the Device interval during the day', async () => {
    const t = await setup({ at: '2026-12-08T15:00:00Z', quietHours: { start: '22:00', end: '06:00' } }); // 9:00 AM
    expect(await t.refreshRate()).toBe(300);
  });

  it('sleeps through quiet hours, asking the Device back when they end', async () => {
    const t = await setup({ at: '2026-12-09T05:30:00Z', quietHours: { start: '22:00', end: '06:00' } }); // 11:30 PM
    expect(await t.refreshRate()).toBe(6.5 * 3600);
  });

  it('starts quiet hours exactly at their start time', async () => {
    const t = await setup({ at: '2026-12-09T04:00:00Z', quietHours: { start: '22:00', end: '06:00' } }); // 10:00 PM
    expect(await t.refreshRate()).toBe(8 * 3600);
  });

  it('handles quiet hours within one day', async () => {
    const t = await setup({ at: '2026-12-08T19:30:00Z', quietHours: { start: '13:00', end: '15:00' } }); // 1:30 PM
    expect(await t.refreshRate()).toBe(1.5 * 3600);
  });

  it('counts real time across the night daylight saving time ends', async () => {
    // 10:00 PM CDT on Oct 31 → 6:00 AM CST on Nov 1 is nine hours, not eight.
    const t = await setup({ at: '2026-11-01T03:00:00Z', quietHours: { start: '22:00', end: '06:00' } });
    expect(await t.refreshRate()).toBe(9 * 3600);
  });

  it('polls at the Device interval all night when the Household has no quiet hours', async () => {
    const t = await setup({ at: '2026-12-09T05:30:00Z', quietHours: null });
    expect(await t.refreshRate()).toBe(300);
  });

  it('comes back within a minute after a poll starts a Calendar refresh, so new Events show promptly', async () => {
    const t = await setup({ at: '2026-12-08T15:00:00Z', quietHours: null });
    t.clock.advanceMinutes(16);
    expect(await t.refreshRate()).toBe(60);
    await t.settle();
    expect(await t.refreshRate()).toBe(300);
  });

  it('gives new Households quiet hours from 10 PM to 6 AM, which Guardians can change or turn off', async () => {
    const t = await setup({ at: '2026-12-09T05:30:00Z' });
    expect((await t.hub.households.get(t.household.id))?.quietHours).toEqual({ start: '22:00', end: '06:00' });
    await t.hub.households.update(t.household.id, { quietHours: null });
    expect(await t.refreshRate()).toBe(300);
  });
});
