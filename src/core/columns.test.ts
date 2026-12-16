import { describe, expect, it } from 'vitest';
import type { ProviderEvent } from './calendar-provider';
import { createTestHub, placesOf, poll, widget } from './test-support';
import type { WidgetInput } from './widgets/widget';

// Default clock: 2026-12-08 15:00 UTC = Tuesday 9:00 AM in America/Chicago.
async function household() {
  const t = createTestHub();
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: 'America/Chicago', showTomorrowFrom: null });
  const add = (displayName: string) => t.hub.members.add(household.id, { displayName, color: '#336699' });
  const [sam, robin, quinn, kit] = [await add('Sam'), await add('Robin'), await add('Quinn'), await add('Kit')];
  /** Give a Member this many Events today. */
  const busy = async (memberId: string, count: number) => {
    const events: ProviderEvent[] = Array.from({ length: count }, (_, i) => ({
      id: `${memberId}-${i}`,
      title: `Event ${i + 1}`,
      start: { dateTime: `2026-12-08T${String(10 + i).padStart(2, '0')}:00:00-06:00` },
      end: { dateTime: `2026-12-08T${String(10 + i).padStart(2, '0')}:30:00-06:00` },
    }));
    t.calendars.setEvents(`gcal:${memberId}`, events);
    await t.hub.calendars.connect(household.id, { providerRef: `gcal:${memberId}`, name: memberId, memberIds: [memberId] });
  };
  /** Check in as a Device of this shape showing these Widgets; where each heading sits in the HTML it is sent. */
  const placesOn = async (widgets: WidgetInput[], device: { orientation?: 'portrait' | 'landscape'; reports?: [number, number] } = {}) => {
    const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets });
    const { credential } = await t.hub.devices.create(household.id, { dashboardId: dashboard.id, width: 758, height: 1024, orientation: device.orientation ?? 'portrait' });
    const headers: Record<string, string> = { 'Access-Token': credential };
    if (device.reports) [headers['png-width'], headers['png-height']] = device.reports.map(String);
    const { html_url } = (await (await t.hub.handle(new Request('https://hub.test/api/display', { headers }))).json()) as { html_url: string };
    return placesOf(await (await t.hub.handle(new Request(html_url))).text());
  };
  return { ...t, household, sam, robin, quinn, kit, busy, placesOn, poll };
}

const half = (w: WidgetInput): WidgetInput => ({ ...w, width: 'half' });

describe('On a tall Device', () => {
  it('sets two half-width Widgets in a row side by side, keeping the rest full width', async () => {
    const t = await household();
    expect(await t.placesOn([widget.date(), half(widget.memberDay(t.sam.id)), half(widget.memberDay(t.robin.id)), widget.memberDay(t.quinn.id)])).toEqual([
      { heading: 'Tuesday, December 8', place: [] },
      { heading: 'Sam', place: ['pair 0', 'half 0'] },
      { heading: 'Robin', place: ['pair 0', 'half 1'] },
      { heading: 'Quinn', place: [] },
    ]);
  });

  it('pairs half-width Widgets two at a time, in order', async () => {
    const t = await household();
    const days = [t.sam, t.robin, t.quinn].map((m) => half(widget.memberDay(m.id)));
    expect(await t.placesOn(days)).toEqual([
      { heading: 'Sam', place: ['pair 0', 'half 0'] },
      { heading: 'Robin', place: ['pair 0', 'half 1'] },
      { heading: 'Quinn', place: [] },
    ]);
  });

  it('draws a half-width Widget with no half-width neighbour full width', async () => {
    const t = await household();
    expect(await t.placesOn([half(widget.memberDay(t.sam.id)), widget.memberDay(t.robin.id), half(widget.memberDay(t.quinn.id))])).toEqual([
      { heading: 'Sam', place: [] },
      { heading: 'Robin', place: [] },
      { heading: 'Quinn', place: [] },
    ]);
  });
});

describe('On a wide Device', () => {
  it('fills down the left column, then the right, keeping the order and balancing the columns', async () => {
    const t = await household();
    const days = [t.sam, t.robin, t.quinn, t.kit].map((m) => widget.memberDay(m.id));
    expect(await t.placesOn(days, { orientation: 'landscape' })).toEqual([
      { heading: 'Sam', place: ['column 0'] },
      { heading: 'Robin', place: ['column 0'] },
      { heading: 'Quinn', place: ['column 1'] },
      { heading: 'Kit', place: ['column 1'] },
    ]);
  });

  it('balances by height, so a busy day can have a column to itself', async () => {
    const t = await household();
    await t.busy(t.sam.id, 6);
    const days = [t.sam, t.robin, t.quinn, t.kit].map((m) => widget.memberDay(m.id));
    expect((await t.placesOn(days, { orientation: 'landscape' })).map((p) => p.place)).toEqual([['column 0'], ['column 1'], ['column 1'], ['column 1']]);
  });

  it('gives a tie to the left column', async () => {
    const t = await household();
    const days = [t.sam, t.robin, t.quinn].map((m) => widget.memberDay(m.id));
    expect((await t.placesOn(days, { orientation: 'landscape' })).map((p) => p.place)).toEqual([['column 0'], ['column 0'], ['column 1']]);
  });

  it('keeps a Date at the top across both columns, then balances the rest', async () => {
    const t = await household();
    const widgets = [widget.date(), widget.weather(), ...[t.sam, t.robin].map((m) => widget.memberDay(m.id))];
    expect(await t.placesOn(widgets, { orientation: 'landscape' })).toEqual([
      { heading: 'Tuesday, December 8', place: [] },
      { heading: 'Sam', place: ['column 0'] },
      { heading: 'Robin', place: ['column 1'] },
    ]);
  });

  it('ignores half-width', async () => {
    const t = await household();
    const days = [t.sam, t.robin, t.quinn, t.kit].map((m) => half(widget.memberDay(m.id)));
    expect((await t.placesOn(days, { orientation: 'landscape' })).map((p) => p.place)).toEqual([['column 0'], ['column 0'], ['column 1'], ['column 1']]);
  });

  it('lays out a Device that reports a wide size the same way', async () => {
    const t = await household();
    const days = [t.sam, t.robin].map((m) => widget.memberDay(m.id));
    expect((await t.placesOn(days, { reports: [1024, 758] })).map((p) => p.place)).toEqual([['column 0'], ['column 1']]);
  });
});

describe('Half-width in the builder', () => {
  it('keeps each Widget\'s width when the Dashboard is saved', async () => {
    const t = await household();
    const dashboard = await t.hub.dashboards.create(t.household.id, { name: 'Hallway', widgets: [widget.date()] });
    await t.hub.dashboards.update(t.household.id, dashboard.id, { widgets: [widget.date(), half(widget.memberDay(t.sam.id)), widget.memberDay(t.robin.id)] });
    expect((await t.hub.dashboards.get(t.household.id, dashboard.id)).widgets.map((w) => w.width)).toEqual(['full', 'half', 'full']);
  });

  it('previews a wide Device in balanced columns', async () => {
    const t = await household();
    const dashboard = await t.hub.dashboards.create(t.household.id, { name: 'Hallway', widgets: [widget.date()] });
    const days = [t.sam, t.robin].map((m) => widget.memberDay(m.id));
    expect(placesOf(await t.hub.dashboards.previewHtml(t.household.id, dashboard.id, { widgets: days, width: 1024, height: 758 })).map((p) => p.place)).toEqual([['column 0'], ['column 1']]);
  });
});
