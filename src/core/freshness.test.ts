import { describe, expect, it } from 'vitest';
import { createTestHub, poll, pollDashboardHtml, converted } from './test-support';

// Clock starts at 2026-12-08 15:00 UTC = 9:00 AM in America/Chicago.
async function setup() {
  const t = createTestHub();
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: 'America/Chicago', staleAfterMinutes: 120 });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets: converted([sam.id]) });
  const { credential } = await t.hub.devices.create(household.id, { dashboardId: dashboard.id, width: 758, height: 1024, orientation: 'portrait' });
  t.calendars.setEvents('gcal:sam', [
    { id: 'a', title: 'Piano lesson', start: { dateTime: '2026-12-08T16:00:00-06:00' }, end: { dateTime: '2026-12-08T16:45:00-06:00' } },
  ]);
  await t.hub.calendars.connect(household.id, { providerRef: 'gcal:sam', name: 'Sam', memberIds: [sam.id] });
  const view = async () => (await pollDashboardHtml(t.hub, credential)).text;
  return { ...t, credential, view };
}

describe('Freshness', () => {
  it('shows when the data was last refreshed', async () => {
    const t = await setup();
    expect(await t.view()).toContain('Updated 9:00 AM');
  });

  it('refreshes a Calendar only once its last sync is more than 15 minutes old, without making the Device wait', async () => {
    const t = await setup();
    const fetchesAfterConnect = t.calendars.fetchCount;

    t.clock.advanceMinutes(10);
    await poll(t.hub, t.credential);
    await t.settle();
    expect(t.calendars.fetchCount).toBe(fetchesAfterConnect);

    t.calendars.setEvents('gcal:sam', [
      { id: 'b', title: 'Soccer', start: { dateTime: '2026-12-08T17:00:00-06:00' }, end: { dateTime: '2026-12-08T18:00:00-06:00' } },
    ]);
    t.clock.advanceMinutes(6);
    const res = await poll(t.hub, t.credential);
    expect(res.status).toBe(200);
    expect(t.calendars.fetchCount).toBe(fetchesAfterConnect); // the refresh runs after the response
    await t.settle();
    expect(t.calendars.fetchCount).toBe(fetchesAfterConnect + 1);

    const text = await t.view();
    expect(text).toContain('Soccer');
    expect(text).not.toContain('Piano lesson');
    expect(text).toContain('Updated 9:16 AM');
  });

  it('keeps the last imported Events when a refresh fails, and marks them out of date past the threshold', async () => {
    const t = await setup();
    t.calendars.fail('gcal:sam');

    t.clock.advanceMinutes(60);
    await poll(t.hub, t.credential);
    await t.settle();
    let text = await t.view();
    expect(text).toContain('Piano lesson');
    expect(text).toContain('Updated 9:00 AM');
    expect(text).not.toContain('May be out of date');

    t.clock.advanceMinutes(61);
    await poll(t.hub, t.credential);
    await t.settle();
    text = await t.view();
    expect(text).toContain('Piano lesson');
    expect(text).toContain('May be out of date');
  });

  it('retries a failing Calendar at most every 15 minutes, not on every poll', async () => {
    const t = await setup();
    t.calendars.fail('gcal:sam');
    t.clock.advanceMinutes(16);
    await poll(t.hub, t.credential);
    await t.settle();
    const afterFirstRetry = t.calendars.fetchCount;

    for (let i = 0; i < 3; i++) {
      t.clock.advanceMinutes(4);
      await poll(t.hub, t.credential);
      await t.settle();
    }
    expect(t.calendars.fetchCount).toBe(afterFirstRetry);

    t.clock.advanceMinutes(4);
    await poll(t.hub, t.credential);
    await t.settle();
    expect(t.calendars.fetchCount).toBe(afterFirstRetry + 1);
  });
});
