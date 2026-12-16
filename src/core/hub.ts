import { createHash, createHmac, randomBytes } from 'node:crypto';
import { buildDashboard } from './dashboard';
import { renderDashboardHtml } from './render-html';
import { nextPollSeconds } from './polling';
import { viewedSize, renderDashboardPng, type ImageSpec } from './render-png';
import type { DashboardContent } from './dashboard';
import type { CalendarProvider } from './calendar-provider';
import type { CalendarMembers, Dashboard, Device, Household, QuietHours, Store } from './store';
import { sameLocation, WEATHER_REFRESH_MINUTES, type DailyForecast, type TemperatureUnit, type WeatherLocation, type WeatherProvider } from './weather';
import { checkWidgets, memberOf, palette, STARTER_WIDGETS } from './widgets/registry';
import type { WidgetInput } from './widgets/widget';

export interface HubDeps {
  store: Store;
  clock: { now(): Date };
  calendarProvider: CalendarProvider;
  weatherProvider: WeatherProvider;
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

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
  }
}

const hashCredential =(credential: string) => createHash('sha256').update(credential).digest('hex');

/** A Calendar is refreshed when a Device polls and its last sync is older than this. */
export const REFRESH_AFTER_MINUTES = 15;

export function createHub({ store, clock, calendarProvider, weatherProvider, renderSecret, defer }: HubDeps) {
  async function syncCalendar(calendarId: string, providerRef: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const now = clock.now();
    const window = { from: new Date(now.getTime() - 86_400_000), to: new Date(now.getTime() + 8 * 86_400_000) };
    try {
      const events = await calendarProvider.listEvents(providerRef, window);
      await store.recordSync(calendarId, { at: now, events });
      return { ok: true };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      await store.recordSync(calendarId, { at: now, error });
      return { ok: false, error };
    }
  }

  async function refreshWeather(householdId: string, place: WeatherLocation, timeZone: string) {
    const at = clock.now();
    try {
      await store.recordWeather(householdId, place, { at, days: await weatherProvider.dailyForecast(place, timeZone) });
    } catch (err) {
      await store.recordWeather(householdId, place, { at, error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** The Household's forecast for its current location, if it has one; schedules a refresh when it is due. */
  async function weatherFor(household: Household): Promise<{ days: DailyForecast[] | null; refreshing: boolean }> {
    const place = household.weatherLocation;
    if (!place) return { days: null, refreshing: false };
    const record = await store.getWeather(household.id);
    const current = record && sameLocation(record, place) ? record : null;
    const due = !current || current.attemptedAt.getTime() < clock.now().getTime() - WEATHER_REFRESH_MINUTES * 60_000;
    if (due) defer(() => refreshWeather(household.id, place, household.timeZone));
    return { days: current?.days ?? null, refreshing: due };
  }

  async function contentFor(device: Pick<Device, 'householdId' | 'dashboardId'>) {
    const dashboard = await store.getDashboard(device.dashboardId);
    const household = await store.getHousehold(device.householdId);
    if (!dashboard || !household || dashboard.householdId !== household.id) return null;
    return contentOf(household, dashboard);
  }

  /** What a Device shows for a Dashboard now; Calendar and weather refreshes are scheduled when due. */
  async function contentOf(household: Household, dashboard: Dashboard) {

    // Weather is fetched (and its refresh scheduled) only when a Widget asks for it.
    let weatherRefreshing = false;
    const { content, calendars } = await buildDashboard({
      household,
      dashboard,
      members: await store.listMembers(household.id),
      calendars: await store.listCalendars(household.id),
      events: (calendarId) => store.listEvents(calendarId),
      async weather() {
        const { days, refreshing } = await weatherFor(household);
        weatherRefreshing = refreshing;
        return days;
      },
      now: clock.now(),
    });

    const refreshBefore = clock.now().getTime() - REFRESH_AFTER_MINUTES * 60_000;
    // A failing Calendar is retried on the same schedule, so it doesn't call the provider on every poll.
    const due = calendars.filter((c) => {
      const last = c.lastAttemptAt ?? c.lastSyncedAt;
      return !last || last.getTime() < refreshBefore;
    });
    if (due.length) defer(() => Promise.all(due.map((c) => syncCalendar(c.id, c.providerRef))));

    return { content, household, refreshing: due.length > 0 || weatherRefreshing };
  }

  /**
   * The origin the Device reached us on, so its image links work from where it is: a LAN address in
   * development (where the server sees itself as localhost) or the public host behind a proxy.
   */
  function deviceFacingOrigin(request: Request, url: URL) {
    const first = (name: string) => request.headers.get(name)?.split(',')[0].trim() || undefined;
    const host = first('x-forwarded-host') ?? first('host') ?? url.host;
    const proto = first('x-forwarded-proto') ?? url.protocol.replace(/:$/, '');
    return `${proto === 'https' ? 'https' : 'http'}://${host}`;
  }

  /**
   * The image to draw. A Device that reports its screen size (the TRMNL plugin sends `png-width` and
   * `png-height` for the reader's current rotation) gets exactly that, drawn upright; otherwise the
   * size and orientation configured for it.
   */
  function imageSpecFor(device: Device, request: Request): ImageSpec {
    const reported = (name: string) => {
      const n = Number(request.headers.get(name));
      return Number.isInteger(n) && n >= 100 && n <= 4000 ? n : null;
    };
    const [width, height] = [reported('png-width'), reported('png-height')];
    if (width && height) return { width, height, orientation: 'portrait', grayLevels: device.grayLevels };
    return { width: device.width, height: device.height, orientation: device.orientation, grayLevels: device.grayLevels };
  }

  async function handleDisplay(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const credential = request.headers.get('access-token') ?? url.searchParams.get('token');
    const device = credential ? await store.findDeviceByCredentialHash(hashCredential(credential)) : null;
    if (!device || device.revoked) return Response.json({ error: 'unauthorized' }, { status: 401 });

    await store.updateDevice(device.id, { lastCheckInAt: clock.now() });
    const found = await contentFor(device);
    if (!found) return Response.json({ error: 'unauthorized' }, { status: 401 });
    const { content, household, refreshing } = found;
    const snapshot: RenderSnapshot = { content, image: imageSpecFor(device, request) };
    const hash = createHmac('sha256', renderSecret).update(JSON.stringify(snapshot)).digest('hex');
    if (!(await store.getRender(hash))) await store.putRender({ hash, content: snapshot });
    const origin = deviceFacingOrigin(request, url);
    return Response.json({
      status: 0,
      filename: hash,
      image_url: `${origin}/api/renders/${hash}.png`,
      html_url: `${origin}/api/renders/${hash}.html`,
      refresh_rate: nextPollSeconds({
        now: clock.now(),
        timeZone: household.timeZone,
        quietHours: household.quietHours,
        intervalSeconds: device.pollIntervalSeconds,
        refreshing,
      }),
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
    return new Response(renderDashboardHtml(snapshot.content, viewedSize(snapshot.image)), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': cacheControl },
    });
  }

  /** A preview drawn upright at the size asked for, within what a Device could report. */
  function previewSpec(p: { width?: number; height?: number }): ImageSpec {
    const size = (n: number | undefined, otherwise: number) => (Number.isInteger(n) && n! >= 100 && n! <= 4000 ? n! : otherwise);
    return { width: size(p.width, 758), height: size(p.height, 1024), orientation: 'portrait', grayLevels: 16 };
  }

  /** Load something a Guardian asked to change, refusing anything outside their Household. */
  async function owned<T extends { householdId: string }>(householdId: string, row: Promise<T | null>, what: string): Promise<T> {
    const found = await row;
    if (!found || found.householdId !== householdId) throw new NotFoundError(what);
    return found;
  }

  /** Check Widgets a Guardian is saving, including that any Member they show is in the Household. */
  async function checkedWidgets(householdId: string, input: WidgetInput[]) {
    const widgets = checkWidgets(input);
    for (const w of widgets) {
      const memberId = memberOf(w);
      if (memberId) await owned(householdId, store.getMember(memberId), 'Member');
    }
    return widgets;
  }

  async function previewContent(householdId: string, dashboardId: string, widgets?: WidgetInput[]) {
    const dashboard = await owned(householdId, store.getDashboard(dashboardId), 'Dashboard');
    const household = await store.getHousehold(householdId);
    if (!household) throw new NotFoundError('Household');
    const shown = widgets ? { ...dashboard, widgets: await checkedWidgets(householdId, widgets) } : dashboard;
    return (await contentOf(household, shown)).content;
  }

  function newCredential() {
    const credential = randomBytes(32).toString('base64url');
    return { credential, credentialHash: hashCredential(credential) };
  }

  return {
    households: {
      create: (h: { name: string; timeZone: string; staleAfterMinutes?: number; quietHours?: QuietHours | null; showTomorrowFrom?: string | null; weatherLocation?: WeatherLocation | null; temperatureUnit?: TemperatureUnit }) =>
        store.createHousehold({
          staleAfterMinutes: 120,
          quietHours: { start: '22:00', end: '06:00' },
          showTomorrowFrom: '19:00',
          weatherLocation: null,
          temperatureUnit: 'fahrenheit',
          ...h,
        }),
      get: (householdId: string) => store.getHousehold(householdId),
      update: (householdId: string, patch: { name?: string; timeZone?: string; staleAfterMinutes?: number; quietHours?: QuietHours | null; showTomorrowFrom?: string | null; weatherLocation?: WeatherLocation | null; temperatureUnit?: TemperatureUnit }) =>
        store.updateHousehold(householdId, patch),
    },
    members: {
      add: (householdId: string, m: { displayName: string; color: string }) => store.addMember({ householdId, ...m }),
      list: (householdId: string) => store.listMembers(householdId),
      async update(householdId: string, memberId: string, patch: { displayName?: string; color?: string }) {
        await owned(householdId, store.getMember(memberId), 'Member');
        await store.updateMember(memberId, patch);
      },
      async remove(householdId: string, memberId: string) {
        const member = await owned(householdId, store.getMember(memberId), 'Member');
        if (member.isGuardian) throw new Error("Remove the Guardian's sign-in before removing them");
        // Their day Widgets go with them, from every Dashboard in the Household; everything else stays.
        for (const d of await store.listDashboards(householdId)) {
          const widgets = d.widgets.filter((w) => memberOf(w) !== memberId);
          if (widgets.length !== d.widgets.length) await store.updateDashboard(d.id, { widgets });
        }
        await store.removeMember(memberId);
      },
    },
    calendars: {
      list: (householdId: string) => store.listCalendars(householdId),
      async update(householdId: string, calendarId: string, patch: { memberIds?: CalendarMembers; name?: string }) {
        await owned(householdId, store.getCalendar(calendarId), 'Calendar');
        await store.updateCalendar(calendarId, {
          ...(patch.name !== undefined && { name: patch.name }),
          ...(patch.memberIds !== undefined && { members: patch.memberIds }),
        });
      },
      /** Refresh a Calendar from its provider now, ignoring the refresh schedule. */
      async sync(householdId: string, calendarId: string) {
        const calendar = await owned(householdId, store.getCalendar(calendarId), 'Calendar');
        return syncCalendar(calendar.id, calendar.providerRef);
      },
      async remove(householdId: string, calendarId: string) {
        await owned(householdId, store.getCalendar(calendarId), 'Calendar');
        await store.removeCalendar(calendarId);
      },
      /** Connect a Calendar and import its Events immediately. */
      async connect(householdId: string, c: { providerRef: string; name: string; memberIds: CalendarMembers }) {
        if (c.memberIds !== 'everyone') {
          for (const id of c.memberIds) await owned(householdId, store.getMember(id), 'Member');
        }
        const calendar = await store.addCalendar({
          householdId,
          name: c.name,
          providerRef: c.providerRef,
          members: c.memberIds,
          lastSyncedAt: null,
          lastAttemptAt: null,
          lastError: null,
        });
        await syncCalendar(calendar.id, calendar.providerRef);
        return calendar;
      },
    },
    dashboards: {
      /** Create a Dashboard; without Widgets it starts with Date, Weather and Everyone's day. */
      async create(householdId: string, d: { name: string; widgets?: WidgetInput[] }) {
        const widgets = await checkedWidgets(householdId, d.widgets ?? STARTER_WIDGETS);
        return store.createDashboard({ householdId, name: d.name, widgets });
      },
      list: (householdId: string) => store.listDashboards(householdId),
      async update(householdId: string, dashboardId: string, patch: { name?: string; widgets?: WidgetInput[] }) {
        await owned(householdId, store.getDashboard(dashboardId), 'Dashboard');
        await store.updateDashboard(dashboardId, {
          ...(patch.name !== undefined && { name: patch.name }),
          ...(patch.widgets !== undefined && { widgets: await checkedWidgets(householdId, patch.widgets) }),
        });
      },
      get: (householdId: string, dashboardId: string) => owned(householdId, store.getDashboard(dashboardId), 'Dashboard'),
      /** What the builder can add: each kind of Widget, with one Member's day per Member. */
      palette: async (householdId: string) => palette(await store.listMembers(householdId)),
      /**
       * The Dashboard as a Device would show it now, as plain HTML; with `widgets`, as it would show those unsaved;
       * with `size`, laid out for a Device of that size (portrait by default).
       */
      async previewHtml(householdId: string, dashboardId: string, p: { widgets?: WidgetInput[]; width?: number; height?: number } = {}) {
        const content = await previewContent(householdId, dashboardId, p.widgets);
        return renderDashboardHtml(content, viewedSize(previewSpec(p)));
      },
      /** The picture a Device of this size would get, upright; with `widgets`, as it would show those unsaved. */
      async previewPng(householdId: string, dashboardId: string, p: { widgets?: WidgetInput[]; width: number; height: number }) {
        return renderDashboardPng(await previewContent(householdId, dashboardId, p.widgets), previewSpec(p));
      },
      async remove(householdId: string, dashboardId: string) {
        await owned(householdId, store.getDashboard(dashboardId), 'Dashboard');
        const users = (await store.listDevices(householdId)).filter((d) => d.dashboardId === dashboardId);
        if (users.some((d) => !d.revoked)) throw new Error('Dashboard is in use by a Device');
        // Revoked Devices can never show it again, so they go with it.
        for (const d of users) await store.removeDevice(d.id);
        await store.removeDashboard(dashboardId);
      },
    },
    devices: {
      /** Enroll a Device. Its credential is returned once and only its hash is kept. */
      async create(
        householdId: string,
        d: {
          dashboardId: string;
          width: number;
          height: number;
          orientation: 'portrait' | 'landscape';
          pollIntervalSeconds?: number;
          grayLevels?: number;
        },
      ) {
        await owned(householdId, store.getDashboard(d.dashboardId), 'Dashboard');
        const { credential, credentialHash } = newCredential();
        const device = await store.createDevice({
          householdId,
          dashboardId: d.dashboardId,
          width: d.width,
          height: d.height,
          orientation: d.orientation,
          grayLevels: d.grayLevels ?? 16,
          pollIntervalSeconds: d.pollIntervalSeconds ?? 300,
          credentialHash,
          revoked: false,
          lastCheckInAt: null,
        });
        return { device, credential };
      },
      list: (householdId: string) => store.listDevices(householdId),
      async update(householdId: string, deviceId: string, patch: { dashboardId?: string; pollIntervalSeconds?: number }) {
        await owned(householdId, store.getDevice(deviceId), 'Device');
        if (patch.dashboardId) await owned(householdId, store.getDashboard(patch.dashboardId), 'Dashboard');
        await store.updateDevice(deviceId, patch);
      },
      /** Issue a new credential; the old one stops working immediately. */
      async replaceCredential(householdId: string, deviceId: string) {
        await owned(householdId, store.getDevice(deviceId), 'Device');
        const { credential, credentialHash } = newCredential();
        await store.updateDevice(deviceId, { credentialHash, revoked: false });
        return { credential };
      },
      /** Revoke a Device so its credential stops working immediately. */
      async revoke(householdId: string, deviceId: string) {
        await owned(householdId, store.getDevice(deviceId), 'Device');
        await store.updateDevice(deviceId, { revoked: true });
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
