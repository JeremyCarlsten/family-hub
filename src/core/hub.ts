import { createHash, createHmac, randomBytes } from 'node:crypto';
import { buildDashboard, contributingCalendars } from './dashboard';
import { renderDashboardHtml } from './render-html';
import { renderDashboardPng, type ImageSpec } from './render-png';
import type { DashboardContent } from './dashboard';
import type { CalendarProvider } from './calendar-provider';
import type { CalendarMembers, Device, Store } from './store';

export interface HubDeps {
  store: Store;
  clock: { now(): Date };
  calendarProvider: CalendarProvider;
  /** Server secret used to make render URLs unguessable. */
  renderSecret: string;
  /** Schedule work to run after the response is sent (Next.js `after` in production). */
  defer: (work: () => Promise<unknown>) => void;
}

export type Hub = ReturnType<typeof createHub>;

/** What a published rendering is built from; its hash is the rendering's address. */
interface RenderSnapshot {
  content: DashboardContent;
  image: ImageSpec;
}

const hashCredential = (credential: string) => createHash('sha256').update(credential).digest('hex');

/** A Calendar is refreshed when a Device polls and its last sync is older than this. */
export const REFRESH_AFTER_MINUTES = 15;

export function createHub({ store, clock, calendarProvider, renderSecret, defer }: HubDeps) {
  async function syncCalendar(calendarId: string, providerRef: string) {
    const now = clock.now();
    const window = { from: new Date(now.getTime() - 86_400_000), to: new Date(now.getTime() + 8 * 86_400_000) };
    try {
      const events = await calendarProvider.listEvents(providerRef, window);
      await store.recordSync(calendarId, { at: now, events });
    } catch (err) {
      await store.recordSync(calendarId, { at: now, error: err instanceof Error ? err.message : String(err) });
    }
  }

  async function contentFor(device: Device) {
    const dashboard = await store.getDashboard(device.dashboardId);
    const household = await store.getHousehold(device.householdId);
    if (!dashboard || !household) return null;
    const members = await store.listMembers(household.id);
    const calendars = contributingCalendars(dashboard, await store.listCalendars(household.id));

    const refreshBefore = clock.now().getTime() - REFRESH_AFTER_MINUTES * 60_000;
    const due = calendars.filter((c) => !c.lastSyncedAt || c.lastSyncedAt.getTime() < refreshBefore);
    if (due.length) defer(() => Promise.all(due.map((c) => syncCalendar(c.id, c.providerRef))));

    const withEvents = await Promise.all(calendars.map(async (calendar) => ({ calendar, events: await store.listEvents(calendar.id) })));
    return buildDashboard({ household, dashboard, members, calendars: withEvents, now: clock.now() });
  }

  async function handleDisplay(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const credential = request.headers.get('access-token') ?? url.searchParams.get('token');
    const device = credential ? await store.findDeviceByCredentialHash(hashCredential(credential)) : null;
    if (!device || device.revoked) return Response.json({ error: 'unauthorized' }, { status: 401 });

    await store.updateDevice(device.id, { lastCheckInAt: clock.now() });
    const content = await contentFor(device);
    if (!content) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const snapshot: RenderSnapshot = {
      content,
      image: { width: device.width, height: device.height, orientation: device.orientation, grayLevels: device.grayLevels },
    };
    const hash = createHmac('sha256', renderSecret).update(JSON.stringify(snapshot)).digest('hex');
    if (!(await store.getRender(hash))) await store.putRender({ hash, content: snapshot });
    return Response.json({
      status: 0,
      filename: hash,
      image_url: `${url.origin}/api/renders/${hash}.png`,
      html_url: `${url.origin}/api/renders/${hash}.html`,
      refresh_rate: device.pollIntervalSeconds,
    });
  }

  async function handleRender(request: Request): Promise<Response> {
    const match = new URL(request.url).pathname.match(/^\/api\/renders\/([0-9a-f]{64})\.(html|png)$/);
    const render = match ? await store.getRender(match[1]) : null;
    if (!match || !render) return new Response('Not found', { status: 404 });
    const snapshot = render.content as RenderSnapshot;
    // The URL is derived from the content, so a rendering never changes once published.
    const cacheControl = 'public, max-age=31536000, immutable';
    if (match[2] === 'png') {
      const png = await renderDashboardPng(snapshot.content, snapshot.image);
      return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png', 'cache-control': cacheControl } });
    }
    return new Response(renderDashboardHtml(snapshot.content), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': cacheControl },
    });
  }

  return {
    households: {
      create: (h: { name: string; timeZone: string; staleAfterMinutes?: number }) =>
        store.createHousehold({ staleAfterMinutes: 120, ...h }),
    },
    members: {
      add: (householdId: string, m: { displayName: string; color: string }) => store.addMember({ householdId, ...m }),
    },
    calendars: {
      /** Connect a Calendar and import its Events immediately. */
      async connect(householdId: string, c: { providerRef: string; name: string; memberIds: CalendarMembers }) {
        const calendar = await store.addCalendar({
          householdId,
          name: c.name,
          providerRef: c.providerRef,
          members: c.memberIds,
          lastSyncedAt: null,
          lastError: null,
        });
        await syncCalendar(calendar.id, calendar.providerRef);
        return calendar;
      },
    },
    dashboards: {
      create: (householdId: string, d: { name: string; memberIds: string[] }) => store.createDashboard({ householdId, ...d }),
    },
    devices: {
      async create(
        householdId: string,
        d: { dashboardId: string; width: number; height: number; orientation: 'portrait' | 'landscape'; pollIntervalSeconds?: number; grayLevels?: number },
      ) {
        const credential = randomBytes(32).toString('base64url');
        const device = await store.createDevice({
          householdId,
          dashboardId: d.dashboardId,
          width: d.width,
          height: d.height,
          orientation: d.orientation,
          grayLevels: d.grayLevels ?? 16,
          pollIntervalSeconds: d.pollIntervalSeconds ?? 300,
          credentialHash: hashCredential(credential),
          revoked: false,
          lastCheckInAt: null,
        });
        return { device, credential };
      },
      list: (householdId: string) => store.listDevices(householdId),
      /** Revoke a Device so its credential stops working immediately. */
      async revoke(householdId: string, deviceId: string) {
        const device = await store.getDevice(deviceId);
        if (device?.householdId === householdId) await store.updateDevice(deviceId, { revoked: true });
      },
    },
    /** The Device-facing HTTP surface: the display endpoint and the renderings it points to. */
    async handle(request: Request): Promise<Response> {
      const { pathname } = new URL(request.url);
      if (pathname === '/api/display') return handleDisplay(request);
      if (pathname.startsWith('/api/renders/')) return handleRender(request);
      return new Response('Not found', { status: 404 });
    },
  };
}
