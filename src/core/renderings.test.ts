import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { createTestHub, poll, converted } from './test-support';

async function setup(device: { width: number; height: number; orientation: 'portrait' | 'landscape' } = { width: 758, height: 1024, orientation: 'portrait' }) {
  const t = createTestHub();
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: 'America/Chicago' });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets: converted([sam.id]) });
  const { credential, device: created } = await t.hub.devices.create(household.id, { dashboardId: dashboard.id, ...device });
  t.calendars.setEvents('gcal:sam', [
    { id: 'a', title: 'Piano lesson', start: { dateTime: '2026-12-08T16:00:00-06:00' }, end: { dateTime: '2026-12-08T16:45:00-06:00' } },
  ]);
  await t.hub.calendars.connect(household.id, { providerRef: 'gcal:sam', name: 'Sam', memberIds: [sam.id] });
  const display = async () => (await (await poll(t.hub, credential)).json()) as { image_url: string; html_url: string; refresh_rate: number; filename: string };
  return { ...t, household, credential, deviceId: created.id, display };
}

async function fetchPng(t: Awaited<ReturnType<typeof setup>>, url: string) {
  const res = await t.hub.handle(new Request(url));
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('image/png');
  return { res, png: PNG.sync.read(Buffer.from(await res.arrayBuffer())) };
}

describe('Renderings', () => {
  it('serves a grayscale PNG at the Device size, limited to its gray levels', async () => {
    const t = await setup();
    const { png } = await fetchPng(t, (await t.display()).image_url);

    expect(png.width).toBe(758);
    expect(png.height).toBe(1024);
    const levels = new Set<number>();
    for (let i = 0; i < png.data.length; i += 4) {
      const [r, g, b] = [png.data[i], png.data[i + 1], png.data[i + 2]];
      expect(r === g && g === b).toBe(true);
      levels.add(r);
    }
    expect(levels.size).toBeGreaterThan(1);
    expect(levels.size).toBeLessThanOrEqual(16);
  });

  it('keeps the physical size for a Device mounted in landscape', async () => {
    const t = await setup({ width: 758, height: 1024, orientation: 'landscape' });
    const { png } = await fetchPng(t, (await t.display()).image_url);
    expect([png.width, png.height]).toEqual([758, 1024]);
  });

  it('draws at the screen size the Device reports, so a reader rotated to landscape gets a landscape image', async () => {
    const t = await setup();
    const res = await t.hub.handle(
      new Request('https://hub.test/api/display', { headers: { 'Access-Token': t.credential, 'png-width': '1024', 'png-height': '758' } }),
    );
    const { png } = await fetchPng(t, ((await res.json()) as { image_url: string }).image_url);
    expect([png.width, png.height]).toEqual([1024, 758]);
  });

  it('falls back to the configured size when the reported size is missing or implausible', async () => {
    const t = await setup();
    const res = await t.hub.handle(
      new Request('https://hub.test/api/display', { headers: { 'Access-Token': t.credential, 'png-width': '0', 'png-height': 'huge' } }),
    );
    const { png } = await fetchPng(t, ((await res.json()) as { image_url: string }).image_url);
    expect([png.width, png.height]).toEqual([758, 1024]);
  });

  it('lets CDNs cache renderings forever, since their URL changes whenever their content does', async () => {
    const t = await setup();
    const { res } = await fetchPng(t, (await t.display()).image_url);
    expect(res.headers.get('cache-control')).toContain('immutable');
  });

  it('keeps the same image URL while nothing changes, and a new one when an Event changes', async () => {
    const t = await setup();
    const first = await t.display();
    t.clock.advanceMinutes(5);
    expect((await t.display()).image_url).toBe(first.image_url);

    t.calendars.setEvents('gcal:sam', [
      { id: 'a', title: 'Piano lesson (moved)', start: { dateTime: '2026-12-08T17:00:00-06:00' }, end: { dateTime: '2026-12-08T17:45:00-06:00' } },
    ]);
    t.clock.advanceMinutes(15);
    await t.display();
    await t.settle();
    const changed = await t.display();
    expect(changed.image_url).not.toBe(first.image_url);
    expect(changed.filename).not.toBe(first.filename);
  });

  it("tells the Device when to poll next, from its configured interval", async () => {
    const t = await setup();
    expect((await t.display()).refresh_rate).toBe(300);
  });

  it('returns not found for a rendering that does not exist', async () => {
    const t = await setup();
    const res = await t.hub.handle(new Request(`https://hub.test/api/renders/${'0'.repeat(64)}.png`));
    expect(res.status).toBe(404);
  });

  it("records each Device's last check-in for Guardians to see", async () => {
    const t = await setup();
    await t.display();
    const [device] = await t.hub.devices.list(t.household.id);
    expect(device.id).toBe(t.deviceId);
    expect(device.lastCheckInAt?.toISOString()).toBe('2026-12-08T15:00:00.000Z');
  });
});
