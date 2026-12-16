import { describe, expect, it } from 'vitest';
import { createTestHub, poll, pollDashboardHtml, widget } from './test-support';
import type { WidgetInput } from './widgets/widget';

const springfield = { name: 'Springfield', latitude: 39.8, longitude: -89.65 };

// Default clock: 2026-12-08 15:00 UTC = Tuesday 9:00 AM in America/Chicago.
async function household(location: typeof springfield | null = null) {
  const t = createTestHub();
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: 'America/Chicago', weatherLocation: location });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const robin = await t.hub.members.add(household.id, { displayName: 'Robin', color: '#993366' });
  /** Check in as a Device showing these Widgets (after any background refresh) and read what it shows. */
  const shown = async (widgets: WidgetInput[]) => {
    const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets });
    const { credential } = await t.hub.devices.create(household.id, { dashboardId: dashboard.id, width: 758, height: 1024, orientation: 'portrait' });
    await poll(t.hub, credential);
    await t.settle();
    return (await pollDashboardHtml(t.hub, credential)).text;
  };
  return { ...t, household, sam, robin, shown };
}

describe('Widgets with nothing to show', () => {
  it("says \"Nothing scheduled\" for a Member's day with no Events", async () => {
    const t = await household();
    const text = await t.shown([widget.memberDay(t.sam.id)]);
    expect(text).toContain('Sam');
    expect(text).toContain('Nothing scheduled');
  });

  it("keeps Everyone's day off the Kindle when it has no Events", async () => {
    const t = await household();
    const text = await t.shown([widget.memberDay(t.sam.id), widget.everyoneDay()]);
    expect(text).toContain('Sam');
    expect(text).not.toContain('Everyone');
  });

  it('keeps Weather off the Kindle when the Household has no weather place', async () => {
    const t = await household(null);
    t.weather.setForecast([{ date: '2026-12-08', highC: 11.1, lowC: 3.3, precipitationChance: 60, condition: 'Showers', icon: 'rain', windKph: 19.3 }]);
    const text = await t.shown([widget.date(), widget.weather()]);
    expect(text).toContain('Tuesday, December 8');
    expect(text).not.toContain('Showers');
    expect(text).not.toMatch(/°/);
  });

  it('keeps Weather off the Kindle when there is no forecast for the shown day', async () => {
    const t = await household(springfield);
    t.weather.setForecast([{ date: '2026-12-09', highC: -1, lowC: -8, precipitationChance: 10, condition: 'Clear', icon: 'clear', windKph: 8 }]);
    const text = await t.shown([widget.date(), widget.weather()]);
    expect(text).toContain('Tuesday, December 8');
    expect(text).not.toContain('Clear');
    expect(text).not.toMatch(/°/);
  });
});

describe('Removing a Member', () => {
  it("removes their day Widgets from every Dashboard, leaving the rest as they were", async () => {
    const t = await household();
    const hallway = await t.hub.dashboards.create(t.household.id, {
      name: 'Hallway',
      widgets: [widget.date(), widget.memberDay(t.sam.id), { ...widget.memberDay(t.robin.id), width: 'half' }, widget.everyoneDay()],
    });
    const kitchen = await t.hub.dashboards.create(t.household.id, { name: 'Kitchen', widgets: [widget.memberDay(t.robin.id), widget.weather()] });
    const before = await t.hub.dashboards.list(t.household.id);

    await t.hub.members.remove(t.household.id, t.robin.id);

    const after = new Map((await t.hub.dashboards.list(t.household.id)).map((d) => [d.id, d]));
    const was = new Map(before.map((d) => [d.id, d]));
    expect(after.get(hallway.id)).toEqual({ ...was.get(hallway.id), widgets: was.get(hallway.id)!.widgets.filter((w) => w.settings.memberId !== t.robin.id) });
    expect(after.get(kitchen.id)!.widgets.map((w) => w.kind)).toEqual(['weather']);
    expect(after.get(hallway.id)!.widgets.map((w) => w.kind)).toEqual(['date', 'member-day', 'everyone-day']);
  });

  it("leaves another Household's Dashboards alone", async () => {
    const t = await household();
    const other = await t.hub.households.create({ name: 'Neighbours', timeZone: 'America/Chicago' });
    const theirs = await t.hub.dashboards.create(other.id, { name: 'Theirs', widgets: [widget.date()] });
    await t.hub.members.remove(t.household.id, t.robin.id);
    expect((await t.hub.dashboards.get(other.id, theirs.id)).widgets.map((w) => w.kind)).toEqual(['date']);
  });
});
