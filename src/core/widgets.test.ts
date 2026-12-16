import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { createTestHub, pollDashboardHtml, visibleText, widget } from './test-support';

// Default clock: 2026-12-08 15:00 UTC = Tuesday 9:00 AM in America/Chicago.
async function household() {
  const t = createTestHub();
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: 'America/Chicago', showTomorrowFrom: null });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const robin = await t.hub.members.add(household.id, { displayName: 'Robin', color: '#993366' });
  t.calendars.setEvents('gcal:family', [
    { id: 'a', title: 'Family dinner', start: { dateTime: '2026-12-08T18:00:00-06:00' }, end: { dateTime: '2026-12-08T19:00:00-06:00' } },
  ]);
  await t.hub.calendars.connect(household.id, { providerRef: 'gcal:family', name: 'Family', memberIds: 'everyone' });
  const deviceFor = async (dashboardId: string) =>
    (await t.hub.devices.create(household.id, { dashboardId, width: 758, height: 1024, orientation: 'portrait' })).credential;
  const view = async (credential: string) => (await pollDashboardHtml(t.hub, credential)).text;
  return { ...t, household, sam, robin, deviceFor, view };
}

/** The headings and date line in the order they appear. */
const order = (text: string, lines: string[]) => text.split('\n').filter((l) => lines.includes(l));

describe('Dashboards are built from Widgets', () => {
  it('shows the Widgets in the order the Dashboard stores them', async () => {
    const t = await household();
    const dashboard = await t.hub.dashboards.create(t.household.id, {
      name: 'Hallway',
      widgets: [widget.everyoneDay(), widget.memberDay(t.robin.id), widget.date(), widget.memberDay(t.sam.id)],
    });
    const text = await t.view(await t.deviceFor(dashboard.id));
    expect(order(text, ['Everyone', 'Robin', 'Tuesday, December 8', 'Sam'])).toEqual(['Everyone', 'Robin', 'Tuesday, December 8', 'Sam']);
  });

  describe('saving', () => {
    const bad: [string, unknown][] = [
      ['an unknown kind', { kind: 'chores' }],
      ['a Weather Style that is not Forecast or Right now', { kind: 'weather', settings: { weatherStyle: 'off' } }],
      ["a Member's day without a Member", { kind: 'member-day', settings: {} }],
      ['settings that are not an object', { kind: 'date', settings: 'big' }],
      ['an unknown width', { kind: 'date', width: 'third' }],
    ];

    it.each(bad)('refuses %s, and keeps the Dashboard as it was', async (_name, bad) => {
      const t = await household();
      const dashboard = await t.hub.dashboards.create(t.household.id, { name: 'Hallway', widgets: [widget.date(), widget.memberDay(t.sam.id)] });
      const credential = await t.deviceFor(dashboard.id);
      const before = await t.view(credential);

      const widgets = [widget.date(), bad] as Parameters<typeof t.hub.dashboards.update>[2]['widgets'];
      await expect(t.hub.dashboards.update(t.household.id, dashboard.id, { widgets })).rejects.toThrow();
      await expect(t.hub.dashboards.create(t.household.id, { name: 'Bad', widgets })).rejects.toThrow();

      expect(await t.view(credential)).toBe(before);
      expect((await t.hub.dashboards.list(t.household.id)).map((d) => d.name)).toEqual(['Hallway']);
    });

    it("refuses a Member's day for a Member of another Household", async () => {
      const t = await household();
      const other = await t.hub.households.create({ name: 'Neighbours', timeZone: 'America/Chicago' });
      const stranger = await t.hub.members.add(other.id, { displayName: 'Stranger', color: '#000000' });
      await expect(t.hub.dashboards.create(t.household.id, { name: 'Hallway', widgets: [widget.memberDay(stranger.id)] })).rejects.toThrow();
      expect(await t.hub.dashboards.list(t.household.id)).toEqual([]);
    });

    it("refuses to change or read another Household's Dashboard", async () => {
      const t = await household();
      const other = await t.hub.households.create({ name: 'Neighbours', timeZone: 'America/Chicago' });
      const theirs = await t.hub.dashboards.create(other.id, { name: 'Theirs', widgets: [widget.date()] });
      await expect(t.hub.dashboards.update(t.household.id, theirs.id, { widgets: [widget.everyoneDay()] })).rejects.toThrow();
      await expect(t.hub.dashboards.previewHtml(t.household.id, theirs.id)).rejects.toThrow();
      expect(await t.hub.dashboards.previewHtml(other.id, theirs.id)).toContain('Tuesday, December 8');
    });
  });
});

describe('the Dashboard builder', () => {
  it("offers Date, Weather, one day per Member, Everyone's day and Note in its palette", async () => {
    const t = await household();
    expect((await t.hub.dashboards.palette(t.household.id)).map((p) => p.label)).toEqual(['Date', 'Weather', "Sam's day", "Robin's day", "Everyone's day", 'Note']);
  });

  it('adds what the palette offers as a working Widget', async () => {
    const t = await household();
    const robinsDay = (await t.hub.dashboards.palette(t.household.id)).find((p) => p.label === "Robin's day")!;
    const dashboard = await t.hub.dashboards.create(t.household.id, { name: 'Hallway', widgets: [{ kind: robinsDay.kind, settings: robinsDay.settings }] });
    expect(await t.view(await t.deviceFor(dashboard.id))).toMatch(/^Family Hub\nRobin\nNothing scheduled$/);
  });

  it('previews unsaved Widgets as a Device would draw them, without changing what Devices show', async () => {
    const t = await household();
    const dashboard = await t.hub.dashboards.create(t.household.id, { name: 'Hallway', widgets: [widget.date()] });
    const credential = await t.deviceFor(dashboard.id);
    const before = await t.view(credential);

    const preview = await t.hub.dashboards.previewHtml(t.household.id, dashboard.id, { widgets: [widget.memberDay(t.sam.id), widget.everyoneDay()] });
    expect(visibleText(preview)).toMatch(/^Family Hub\nSam\nNothing scheduled\nEveryone\n6:00 PM – 7:00 PM Family dinner$/);
    expect(await t.view(credential)).toBe(before);
  });

  it('previews as a picture the size of the Device, portrait or landscape', async () => {
    const t = await household();
    const dashboard = await t.hub.dashboards.create(t.household.id, { name: 'Hallway' });
    for (const [width, height] of [[758, 1024], [1024, 758]]) {
      const png = PNG.sync.read(await t.hub.dashboards.previewPng(t.household.id, dashboard.id, { widgets: [widget.date()], width, height }));
      expect([png.width, png.height]).toEqual([width, height]);
    }
  });

  it('refuses a preview with Widgets that could not be saved', async () => {
    const t = await household();
    const dashboard = await t.hub.dashboards.create(t.household.id, { name: 'Hallway' });
    await expect(t.hub.dashboards.previewHtml(t.household.id, dashboard.id, { widgets: [{ kind: 'chores' }] })).rejects.toThrow();
  });

  it("opens only the Guardian's own Household's Dashboards", async () => {
    const t = await household();
    const other = await t.hub.households.create({ name: 'Neighbours', timeZone: 'America/Chicago' });
    const theirs = await t.hub.dashboards.create(other.id, { name: 'Theirs' });
    await expect(t.hub.dashboards.get(t.household.id, theirs.id)).rejects.toThrow();
    await expect(t.hub.dashboards.previewPng(t.household.id, theirs.id, { width: 758, height: 1024 })).rejects.toThrow();
    expect((await t.hub.dashboards.get(other.id, theirs.id)).name).toBe('Theirs');
  });
});
