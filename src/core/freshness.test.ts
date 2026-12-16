import { describe, expect, it } from 'vitest';
import { createTestHub, poll, pollDashboardHtml, converted, widget } from './test-support';
import type { WidgetInput } from './widgets/widget';

// Clock starts at 2026-12-08 15:00 UTC = 9:00 AM in America/Chicago.
async function setup(widgets?: (samId: string) => WidgetInput[]) {
  const t = createTestHub();
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: 'America/Chicago', staleAfterMinutes: 120 });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets: widgets ? widgets(sam.id) : converted([sam.id]) });
  const { credential } = await t.hub.devices.create(household.id, { dashboardId: dashboard.id, width: 758, height: 1024, orientation: 'portrait' });
  t.calendars.setEvents('gcal:sam', [
    { id: 'a', title: 'Piano lesson', start: { dateTime: '2026-12-08T16:00:00-06:00' }, end: { dateTime: '2026-12-08T16:45:00-06:00' } },
  ]);
  await t.hub.calendars.connect(household.id, { providerRef: 'gcal:sam', name: 'Sam', memberIds: [sam.id] });
  const view = async () => (await pollDashboardHtml(t.hub, credential)).text;
  return { ...t, household, credential, view };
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

describe('The out-of-date warning', () => {
  /** Let Sam's Calendar fail until its data is older than the two-hour threshold. */
  const goStale = async (t: Awaited<ReturnType<typeof setup>>) => {
    t.calendars.fail('gcal:sam');
    t.clock.advanceMinutes(121);
    await poll(t.hub, t.credential);
    await t.settle();
  };
  const withoutDate = (samId: string) => [widget.memberDay(samId)];
  const withDate = (samId: string) => [widget.date(), widget.memberDay(samId)];
  const count = (text: string, phrase: string) => text.split(phrase).length - 1;

  it('draws no date line on a Dashboard without a Date Widget', async () => {
    const t = await setup(withoutDate);
    const text = await t.view();
    expect(text).toContain('Piano lesson');
    expect(text).not.toContain('Tuesday, December 8');
  });

  it('shows no warning while the data is fresh, with or without the Date', async () => {
    for (const widgets of [withoutDate, withDate]) {
      const t = await setup(widgets);
      expect(await t.view()).not.toContain('May be out of date');
    }
  });

  it('still warns, with when it was updated, on a Dashboard without a Date Widget', async () => {
    const t = await setup(withoutDate);
    await goStale(t);
    const text = await t.view();
    expect(count(text, 'May be out of date')).toBe(1);
    expect(text).toContain('Updated 9:00 AM');
    expect(text).not.toContain('Tuesday, December 8');
  });

  it('makes room for the warning, so a busy day gives up an Event rather than run off the bottom', async () => {
    const t = await setup(withoutDate);
    t.calendars.setEvents(
      'gcal:sam',
      Array.from({ length: 6 }, (_, i) => ({ id: `e${i}`, title: `Thing ${i + 1}`, start: { dateTime: `2026-12-08T${10 + i}:00:00-06:00` }, end: { dateTime: `2026-12-08T${10 + i}:30:00-06:00` } })),
    );
    // Sync the six Events, then let the Calendar fail until the data is stale.
    t.clock.advanceMinutes(16);
    await poll(t.hub, t.credential);
    await t.settle();
    // Tall enough for a day of six Events, but not for six and the warning.
    const dashboardId = (await t.hub.dashboards.list(t.household.id))[0].id;
    const small = await t.hub.devices.create(t.household.id, { dashboardId, width: 300, height: 414, orientation: 'portrait' });
    const things = async () => (await pollDashboardHtml(t.hub, small.credential)).text.split('\n').filter((l) => l.includes('Thing'));
    expect(await things()).toHaveLength(6);
    await goStale(t);
    const text = (await pollDashboardHtml(t.hub, small.credential)).text;
    expect(text).toContain('May be out of date');
    expect(text.split('\n').filter((l) => l.includes('Thing'))).toHaveLength(5);
    expect(text).toContain('+1 more');
  });

  it('warns once, under the date, when the Dashboard has a Date Widget', async () => {
    const t = await setup(withDate);
    await goStale(t);
    const text = await t.view();
    expect(count(text, 'May be out of date')).toBe(1);
    expect(count(text, 'Updated 9:00 AM')).toBe(1);
  });
});
