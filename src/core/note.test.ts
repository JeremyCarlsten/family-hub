import { describe, expect, it } from 'vitest';
import { createTestHub, pollDashboardHtml, widget } from './test-support';
import type { WidgetInput } from './widgets/widget';

// Default clock: 2026-12-08 15:00 UTC = Tuesday 9:00 AM in America/Chicago.
async function household() {
  const t = createTestHub();
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: 'America/Chicago', showTomorrowFrom: null });
  /** A Device showing these Widgets; read what it shows now. */
  const device = async (widgets: WidgetInput[]) => {
    const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets });
    const { credential } = await t.hub.devices.create(household.id, { dashboardId: dashboard.id, width: 758, height: 1024, orientation: 'portrait' });
    return { dashboard, shown: async () => (await pollDashboardHtml(t.hub, credential)).text };
  };
  return { ...t, household, device };
}

describe('A Note', () => {
  it('shows its text on the Device', async () => {
    const t = await household();
    const { shown } = await t.device([widget.date(), widget.note('Bins go out tonight')]);
    expect(await shown()).toContain('Bins go out tonight');
  });

  it('shows until the end of its show-until day in the Household time zone, then not at all', async () => {
    const t = await household();
    const { shown } = await t.device([widget.date(), widget.note('Grandma visits', '2026-12-09')]);
    expect(await shown()).toContain('Grandma visits');
    // Wednesday 11:59 PM in Chicago (05:59 UTC Thursday): still the show-until day there.
    t.clock.advanceMinutes(38 * 60 + 59);
    expect(await shown()).toContain('Grandma visits');
    // One minute later it is Thursday in Chicago.
    t.clock.advanceMinutes(1);
    const text = await shown();
    expect(text).not.toContain('Grandma visits');
    expect(text).toContain('Thursday, December 10');
  });

  it('shows indefinitely without a show-until date', async () => {
    const t = await household();
    const { shown } = await t.device([widget.note('Feed the cat')]);
    t.clock.advanceMinutes(60 * 24 * 400);
    expect(await shown()).toContain('Feed the cat');
  });

  it('stays on the Dashboard after it stops showing, to be used again', async () => {
    const t = await household();
    const { dashboard, shown } = await t.device([widget.date(), widget.note('Grandma visits', '2026-12-07')]);
    const text = await shown();
    expect(text).toContain('Tuesday, December 8');
    expect(text).not.toContain('Grandma visits');
    expect((await t.hub.dashboards.get(t.household.id, dashboard.id)).widgets.map((w) => w.settings.text)).toEqual([undefined, 'Grandma visits']);
  });

  it.each([
    ['empty text', { text: '   ', showUntil: null }, 'A Note needs some text'],
    ['text over 120 characters', { text: 'x'.repeat(121), showUntil: null }, 'A Note can be at most 120 characters'],
    ['a show-until that is not a date', { text: 'Hi', showUntil: 'next week' }, 'A Note\'s "show until" must be a date'],
    ['a show-until that is not a real day', { text: 'Hi', showUntil: '2026-02-30' }, 'A Note\'s "show until" must be a date'],
  ])('refuses %s on save', async (_, settings, reason) => {
    const t = await household();
    const { dashboard } = await t.device([widget.date()]);
    await expect(t.hub.dashboards.update(t.household.id, dashboard.id, { widgets: [{ kind: 'note', settings }] })).rejects.toThrow(reason);
  });

  it('keeps its text trimmed, up to 120 characters', async () => {
    const t = await household();
    const { dashboard } = await t.device([widget.note(`  ${'x'.repeat(120)}  `)]);
    expect((await t.hub.dashboards.get(t.household.id, dashboard.id)).widgets[0].settings.text).toBe('x'.repeat(120));
  });

  it('previews in the builder as the Device shows it', async () => {
    const t = await household();
    const { dashboard } = await t.device([widget.date()]);
    const preview = await t.hub.dashboards.previewHtml(t.household.id, dashboard.id, { widgets: [widget.date(), widget.note('Bins go out tonight')] });
    expect(preview).toContain('Bins go out tonight');
  });
});
