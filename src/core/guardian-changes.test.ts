import { describe, expect, it } from 'vitest';
import { createTestHub, poll, pollDashboardHtml, converted } from './test-support';

async function setup() {
  const t = createTestHub();
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: 'America/Chicago' });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const robin = await t.hub.members.add(household.id, { displayName: 'Robin', color: '#993366' });
  const hallway = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets: converted([sam.id]) });
  const bedroom = await t.hub.dashboards.create(household.id, { name: 'Bedroom', widgets: converted([robin.id]) });
  const { credential, device } = await t.hub.devices.create(household.id, { dashboardId: hallway.id, width: 758, height: 1024, orientation: 'portrait' });
  t.calendars.setEvents('gcal:kids', [
    { id: 'a', title: 'Swim', start: { dateTime: '2026-12-08T16:00:00-06:00' }, end: { dateTime: '2026-12-08T17:00:00-06:00' } },
  ]);
  const calendar = await t.hub.calendars.connect(household.id, { providerRef: 'gcal:kids', name: 'Kids', memberIds: [sam.id] });
  const view = async (c = credential) => (await pollDashboardHtml(t.hub, c)).text;
  return { ...t, household, sam, robin, hallway, bedroom, credential, device, calendar, view };
}

describe('Guardian changes reach the Device', () => {
  it('renaming a Member shows the new name', async () => {
    const t = await setup();
    await t.hub.members.update(t.household.id, t.sam.id, { displayName: 'Sammy' });
    expect(await t.view()).toContain('Sammy');
  });

  it('removing a Member takes them off every Dashboard', async () => {
    const t = await setup();
    await t.hub.members.remove(t.household.id, t.sam.id);
    const text = await t.view();
    expect(text).not.toContain('Sam');
    expect(text).not.toContain('Swim');
  });

  it("changing a Calendar's Members moves its Events", async () => {
    const t = await setup();
    await t.hub.dashboards.update(t.household.id, t.hallway.id, { widgets: converted([t.sam.id, t.robin.id]) });
    await t.hub.calendars.update(t.household.id, t.calendar.id, { memberIds: [t.robin.id] });
    const text = await t.view();
    expect(text).toMatch(/Robin\n4:00 PM – 5:00 PM Swim/);
    expect(text).toMatch(/Sam\nNothing scheduled/);
  });

  it('Sync now shows a Calendar change right away, without waiting for the refresh schedule', async () => {
    const t = await setup();
    await t.view();
    t.calendars.setEvents('gcal:kids', [
      { id: 'b', title: 'Dentist', start: { dateTime: '2026-12-08T13:00:00-06:00' }, end: { dateTime: '2026-12-08T14:00:00-06:00' } },
    ]);
    t.clock.advanceMinutes(1);
    expect(await t.view()).toContain('Swim');

    expect(await t.hub.calendars.sync(t.household.id, t.calendar.id)).toEqual({ ok: true });
    const text = await t.view();
    expect(text).toContain('Dentist');
    expect(text).not.toContain('Swim');
  });

  it('Sync now reports a failed refresh and keeps the previous Events', async () => {
    const t = await setup();
    t.calendars.fail('gcal:kids');
    const result = await t.hub.calendars.sync(t.household.id, t.calendar.id);
    expect(result.ok).toBe(false);
    expect(await t.view()).toContain('Swim');
  });

  it("Sync now refuses another Household's Calendar", async () => {
    const t = await setup();
    const other = await t.hub.households.create({ name: 'Elsewhere', timeZone: 'America/Chicago' });
    await expect(t.hub.calendars.sync(other.id, t.calendar.id)).rejects.toThrow();
  });

  it('removing a Calendar removes its Events', async () => {
    const t = await setup();
    await t.hub.calendars.remove(t.household.id, t.calendar.id);
    expect(await t.view()).not.toContain('Swim');
  });

  it('pointing a Device at another Dashboard changes what it shows', async () => {
    const t = await setup();
    await t.hub.devices.update(t.household.id, t.device.id, { dashboardId: t.bedroom.id, pollIntervalSeconds: 600 });
    const text = await t.view();
    expect(text).toContain('Robin');
    expect(text).not.toContain('Sam');
    const body = (await (await poll(t.hub, t.credential)).json()) as { refresh_rate: number };
    expect(body.refresh_rate).toBe(600);
  });

  it('replacing a Device credential stops the old one working', async () => {
    const t = await setup();
    const { credential: replacement } = await t.hub.devices.replaceCredential(t.household.id, t.device.id);
    expect((await poll(t.hub, t.credential)).status).toBe(401);
    expect((await poll(t.hub, replacement)).status).toBe(200);
  });

  it("changing the Household time zone changes what today is", async () => {
    const t = await setup();
    // 15:00 UTC is already the next day in Tokyo.
    await t.hub.households.update(t.household.id, { timeZone: 'Asia/Tokyo' });
    expect(await t.view()).toContain('Wednesday, December 9');
  });

  it("refuses to change another Household's things", async () => {
    const t = await setup();
    const other = await t.hub.households.create({ name: 'Neighbors', timeZone: 'America/Chicago' });
    await expect(t.hub.members.update(other.id, t.sam.id, { displayName: 'Hacked' })).rejects.toThrow();
    await expect(t.hub.devices.revoke(other.id, t.device.id)).rejects.toThrow();
    expect(await t.view()).toContain('Sam');
  });

  it('previews a Dashboard exactly as its Device shows it', async () => {
    const t = await setup();
    const { html } = await pollDashboardHtml(t.hub, t.credential);
    expect(await t.hub.dashboards.previewHtml(t.household.id, t.hallway.id)).toBe(html);
  });

  it('deletes a Dashboard used only by revoked Devices, removing those Devices', async () => {
    const t = await setup();
    await t.hub.devices.revoke(t.household.id, t.device.id);
    await t.hub.dashboards.remove(t.household.id, t.hallway.id);
    expect((await t.hub.dashboards.list(t.household.id)).map((d) => d.name)).toEqual(['Bedroom']);
    expect(await t.hub.devices.list(t.household.id)).toEqual([]);
  });

  it('does not delete a Dashboard that a Device still shows', async () => {
    const t = await setup();
    await expect(t.hub.dashboards.remove(t.household.id, t.hallway.id)).rejects.toThrow(/in use/);
    await t.hub.dashboards.remove(t.household.id, t.bedroom.id);
    expect((await t.hub.dashboards.list(t.household.id)).map((d) => d.name)).toEqual(['Hallway']);
  });
});
