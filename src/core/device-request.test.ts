import { describe, expect, it } from 'vitest';
import { createTestHub, poll, pollDashboardHtml, converted } from './test-support';

async function householdWithOneKindle(opts: { timeZone?: string } = {}) {
  const t = createTestHub();
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: opts.timeZone ?? 'America/Chicago' });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets: converted([sam.id]) });
  const { credential, device } = await t.hub.devices.create(household.id, {
    dashboardId: dashboard.id,
    width: 758,
    height: 1024,
    orientation: 'portrait',
  });
  return { ...t, household, sam, dashboard, credential, deviceId: device.id };
}

describe('Device request', () => {
  it("shows a Member's timed Event for today under their name", async () => {
    const t = await householdWithOneKindle();
    t.calendars.setEvents('gcal:sam', [
      { id: 'e1', title: 'Piano lesson', start: { dateTime: '2026-12-08T16:00:00-06:00' }, end: { dateTime: '2026-12-08T16:45:00-06:00' } },
    ]);
    await t.hub.calendars.connect(t.household.id, { providerRef: 'gcal:sam', name: 'Sam', memberIds: [t.sam.id] });

    const { text } = await pollDashboardHtml(t.hub, t.credential);

    expect(text).toContain('Sam');
    expect(text).toMatch(/4:00 PM\s*–\s*4:45 PM\s*Piano lesson/);
  });

  it('points image links at the address the Device used, even when the server sees itself as localhost', async () => {
    const t = await householdWithOneKindle();
    const res = await t.hub.handle(
      new Request('http://localhost:3000/api/display', { headers: { 'access-token': t.credential, host: '192.168.1.20:3000' } }),
    );
    const body = (await res.json()) as { image_url: string; html_url: string };
    expect(body.image_url).toMatch(/^http:\/\/192\.168\.1\.20:3000\/api\/renders\/[0-9a-f]{64}\.png$/);
    expect(body.html_url.startsWith('http://192.168.1.20:3000/')).toBe(true);
  });

  it('keeps the scheme a proxy reports, so hosted Devices get https links', async () => {
    const t = await householdWithOneKindle();
    const res = await t.hub.handle(
      new Request('http://internal:3000/api/display', {
        headers: { 'access-token': t.credential, 'x-forwarded-host': 'hub.example', 'x-forwarded-proto': 'https' },
      }),
    );
    const body = (await res.json()) as { image_url: string };
    expect(body.image_url.startsWith('https://hub.example/api/renders/')).toBe(true);
  });

  it('rejects unknown, missing and revoked credentials identically', async () => {
    const t = await householdWithOneKindle();
    const unknown = await poll(t.hub, 'not-a-real-credential');
    const missing = await poll(t.hub, null);
    await t.hub.devices.revoke(t.household.id, t.deviceId);
    const revoked = await poll(t.hub, t.credential);

    for (const res of [unknown, missing, revoked]) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'unauthorized' });
    }
  });

  it('accepts the credential as a query parameter for clients that cannot send headers', async () => {
    const t = await householdWithOneKindle();
    const res = await t.hub.handle(new Request(`https://hub.test/api/display?token=${t.credential}`));
    expect(res.status).toBe(200);
  });
});
