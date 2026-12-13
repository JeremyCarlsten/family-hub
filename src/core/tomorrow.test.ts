import { describe, expect, it } from 'vitest';
import type { ProviderEvent } from './calendar-provider';
import { createTestHub, pollDashboardHtml, converted } from './test-support';

// America/Chicago is UTC−6 in December. 2026-12-08 is a Tuesday.
async function household(startIso: string, showTomorrowFrom?: string | null) {
  const t = createTestHub(startIso);
  const household = await t.hub.households.create({
    name: 'The Testers',
    timeZone: 'America/Chicago',
    ...(showTomorrowFrom !== undefined && { showTomorrowFrom }),
  });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets: converted([sam.id]) });
  const { credential } = await t.hub.devices.create(household.id, { dashboardId: dashboard.id, width: 758, height: 1024, orientation: 'portrait' });
  const events: ProviderEvent[] = [
    { id: 'a', title: 'Band practice', start: { dateTime: '2026-12-08T20:00:00-06:00' }, end: { dateTime: '2026-12-08T21:00:00-06:00' } },
    { id: 'b', title: 'Field trip', start: { dateTime: '2026-12-09T08:00:00-06:00' }, end: { dateTime: '2026-12-09T15:00:00-06:00' } },
  ];
  t.calendars.setEvents('gcal:sam', events);
  await t.hub.calendars.connect(household.id, { providerRef: 'gcal:sam', name: 'Sam', memberIds: [sam.id] });
  const view = async () => (await pollDashboardHtml(t.hub, credential)).text;
  return { ...t, household, view };
}

describe('Showing tomorrow in the evening', () => {
  it('shows today until the evening switch time', async () => {
    const text = await (await household('2026-12-09T00:59:00Z', '19:00')).view(); // 6:59 PM Tuesday
    expect(text).toContain('Tuesday, December 8');
    expect(text).toContain('Band practice');
    expect(text).not.toContain('Field trip');
  });

  it("switches to tomorrow's Events from the evening switch time, and says so", async () => {
    const text = await (await household('2026-12-09T01:00:00Z', '19:00')).view(); // 7:00 PM Tuesday
    expect(text).toContain('Tomorrow, Wed Dec 9');
    expect(text).toContain('8:00 AM – 3:00 PM Field trip');
    expect(text).not.toContain('Band practice');
  });

  it('goes back to plain "today" at midnight, when tomorrow arrives', async () => {
    const text = await (await household('2026-12-09T06:00:00Z', '19:00')).view(); // midnight Wednesday
    expect(text).toContain('Wednesday, December 9');
    expect(text).not.toContain('Tomorrow');
    expect(text).toContain('Field trip');
  });

  it('shows today all evening when the Household turns the switch off', async () => {
    const text = await (await household('2026-12-09T04:00:00Z', null)).view(); // 10:00 PM Tuesday
    expect(text).toContain('Tuesday, December 8');
    expect(text).toContain('Band practice');
  });

  it('switches at 7 PM unless the Household changes it', async () => {
    const t = await household('2026-12-09T01:00:00Z');
    expect((await t.hub.households.get(t.household.id))?.showTomorrowFrom).toBe('19:00');
    expect(await t.view()).toContain('Tomorrow, Wed Dec 9');
  });
});
