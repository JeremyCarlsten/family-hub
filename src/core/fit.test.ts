import { describe, expect, it } from 'vitest';
import type { ProviderEvent } from './calendar-provider';
import { createTestHub, visibleText, widget } from './test-support';
import type { WidgetInput } from './widgets/widget';

// Default clock: 2026-12-08 15:00 UTC = Tuesday 9:00 AM in America/Chicago.
const NAMES = ['Sam', 'Robin', 'Quinn', 'Kit'];

async function household(eventsEach: number) {
  const t = createTestHub();
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: 'America/Chicago', showTomorrowFrom: null });
  const members = [];
  for (const displayName of NAMES) {
    const m = await t.hub.members.add(household.id, { displayName, color: '#336699' });
    members.push(m);
    const events: ProviderEvent[] = Array.from({ length: eventsEach }, (_, i) => ({
      id: `${m.id}-${i}`,
      title: `${displayName} thing ${i + 1}`,
      start: { dateTime: `2026-12-08T${String(9 + i).padStart(2, '0')}:00:00-06:00` },
      end: { dateTime: `2026-12-08T${String(9 + i).padStart(2, '0')}:30:00-06:00` },
    }));
    t.calendars.setEvents(`gcal:${m.id}`, events);
    await t.hub.calendars.connect(household.id, { providerRef: `gcal:${m.id}`, name: displayName, memberIds: [m.id] });
  }
  const widgets: WidgetInput[] = [widget.date(), ...members.map((m) => widget.memberDay(m.id))];
  /** Check in as a Device of this size and read what each day Widget shows. */
  const shown = async (device: { width: number; height: number; orientation?: 'portrait' | 'landscape' }) => {
    const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets });
    const { credential } = await t.hub.devices.create(household.id, { dashboardId: dashboard.id, orientation: 'portrait', ...device });
    const { html_url } = (await (await t.hub.handle(new Request('https://hub.test/api/display', { headers: { 'Access-Token': credential } }))).json()) as { html_url: string };
    const lines = visibleText(await (await t.hub.handle(new Request(html_url))).text()).split('\n');
    return {
      lines,
      days: NAMES.map((name) => {
        // The day's lines run from its heading to the next heading.
        const start = lines.indexOf(name);
        const end = lines.findIndex((l, i) => i > start && NAMES.includes(l));
        const own = lines.slice(start + 1, end < 0 ? undefined : end);
        const more = own.map((l) => l.match(/^\+(\d+) more$/)).find(Boolean);
        return { name, heading: start >= 0, events: own.filter((l) => l.includes(`${name} thing`)).length, more: more ? Number(more[1]) : 0 };
      }),
    };
  };
  /** The builder's preview of the same Widgets at this size, read the same way. */
  const previewed = async (size: { width: number; height: number }) => {
    const dashboard = await t.hub.dashboards.create(household.id, { name: 'Preview', widgets: [widget.date()] });
    return visibleText(await t.hub.dashboards.previewHtml(household.id, dashboard.id, { widgets, ...size })).split('\n');
  };
  return { shown, previewed };
}

describe('Fitting a busy day', () => {
  it('keeps every Widget on a busy day, with fewer Events and "+N more" that add up', async () => {
    const { shown } = await household(9);
    const { lines, days } = await shown({ width: 758, height: 1024 });
    expect(lines).toContain('Tuesday, December 8');
    for (const day of days) {
      expect(day.heading).toBe(true);
      expect(day.events).toBeLessThan(6);
      expect(day.events + day.more).toBe(9);
    }
  });

  it('shows up to six Events a day when they fit', async () => {
    const { shown } = await household(2);
    expect((await shown({ width: 758, height: 1024 })).days.map((d) => [d.events, d.more])).toEqual(NAMES.map(() => [2, 0]));
  });

  it('still stops at six Events a day', async () => {
    const t = await household(8);
    // A Device tall enough for everything.
    expect((await t.shown({ width: 758, height: 4000 })).days.map((d) => [d.events, d.more])).toEqual(NAMES.map(() => [6, 2]));
  });

  it('fits to the Device: a smaller Device shows fewer Events', async () => {
    const { shown } = await household(6);
    const total = async (device: { width: number; height: number; orientation?: 'portrait' | 'landscape' }) =>
      (await shown(device)).days.reduce((n, d) => n + d.events, 0);
    const tall = await total({ width: 758, height: 1024 });
    expect(await total({ width: 600, height: 800 })).toBeLessThan(tall);
    for (const d of (await shown({ width: 600, height: 800 })).days) expect(d.events + d.more).toBe(6);
  });

  it('fits a landscape Device to its own size, two columns holding more Events than one long one here', async () => {
    const { shown } = await household(9);
    const portrait = await shown({ width: 758, height: 1024 });
    const landscape = await shown({ width: 758, height: 1024, orientation: 'landscape' });
    for (const day of landscape.days) {
      expect(day.heading).toBe(true);
      expect(day.events + day.more).toBe(9);
    }
    const total = (days: { events: number }[]) => days.reduce((n, d) => n + d.events, 0);
    expect(total(landscape.days)).toBeGreaterThan(total(portrait.days));
  });

  it('shows the builder the same fitted result a Device gets', async () => {
    const { shown, previewed } = await household(9);
    const device = (await shown({ width: 758, height: 1024 })).lines;
    expect(await previewed({ width: 758, height: 1024 })).toEqual(device);
  });

  it('says "+N more" rather than "Nothing scheduled" when a day gives up every Event', async () => {
    const { shown } = await household(9);
    const { lines, days } = await shown({ width: 400, height: 420 });
    expect(days.map((d) => [d.heading, d.events, d.more])).toEqual(NAMES.map(() => [true, 0, 9]));
    expect(lines).not.toContain('Nothing scheduled');
  });
});
