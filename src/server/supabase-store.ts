import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProviderEvent } from '@/core/calendar-provider';
import type { Calendar, Dashboard, Device, Household, Member, Store } from '@/core/store';
import { sameLocation, type DailyForecast, type TemperatureUnit, type WeatherRecord, type WeatherStyle } from '@/core/weather';

type Row = Record<string, unknown>;

const date = (v: unknown) => (v ? new Date(v as string) : null);

const toHousehold = (r: Row): Household => ({
  id: r.id as string,
  name: r.name as string,
  timeZone: r.time_zone as string,
  staleAfterMinutes: r.stale_after_minutes as number,
  quietHours: r.quiet_start && r.quiet_end ? { start: r.quiet_start as string, end: r.quiet_end as string } : null,
  showTomorrowFrom: (r.show_tomorrow_from as string | null) ?? null,
  weatherLocation:
    r.weather_name != null
      ? { name: r.weather_name as string, latitude: r.weather_latitude as number, longitude: r.weather_longitude as number }
      : null,
  temperatureUnit: r.temperature_unit as TemperatureUnit,
});
const toMember = (r: Row): Member => ({
  id: r.id as string,
  householdId: r.household_id as string,
  displayName: r.display_name as string,
  color: r.color as string,
  isGuardian: r.user_id != null,
});
const toCalendar = (r: Row): Calendar => ({
  id: r.id as string,
  householdId: r.household_id as string,
  name: r.name as string,
  providerRef: r.provider_ref as string,
  members: r.for_everyone ? 'everyone' : (r.member_ids as string[]),
  lastSyncedAt: date(r.last_synced_at),
  lastAttemptAt: date(r.last_attempted_at),
  lastError: (r.last_error as string | null) ?? null,
});
const toDashboard = (r: Row): Dashboard => ({
  id: r.id as string,
  householdId: r.household_id as string,
  name: r.name as string,
  memberIds: r.member_ids as string[],
  weatherStyle: r.weather_style as WeatherStyle,
});
const toDevice = (r: Row): Device => ({
  id: r.id as string,
  householdId: r.household_id as string,
  dashboardId: r.dashboard_id as string,
  width: r.width as number,
  height: r.height as number,
  orientation: r.orientation as Device['orientation'],
  grayLevels: r.gray_levels as number,
  pollIntervalSeconds: r.poll_interval_seconds as number,
  credentialHash: r.credential_hash as string,
  revoked: r.revoked as boolean,
  lastCheckInAt: date(r.last_check_in_at),
});

/** Map a camelCase patch to column names, dropping undefined values. */
function columns(patch: Record<string, unknown>, names: Record<string, string>): Row {
  const out: Row = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (key === 'members') {
      out.for_everyone = value === 'everyone';
      out.member_ids = value === 'everyone' ? [] : value;
      continue;
    }
    if (key === 'weatherLocation') {
      const w = value as Household['weatherLocation'];
      out.weather_name = w?.name ?? null;
      out.weather_latitude = w?.latitude ?? null;
      out.weather_longitude = w?.longitude ?? null;
      continue;
    }
    if (key === 'quietHours') {
      const q = value as Household['quietHours'];
      out.quiet_start = q?.start ?? null;
      out.quiet_end = q?.end ?? null;
      continue;
    }
    const column = names[key];
    if (!column) throw new Error(`unknown field ${key}`);
    out[column] = value instanceof Date ? value.toISOString() : value;
  }
  return out;
}

const NAMES: Record<string, string> = {
  householdId: 'household_id',
  name: 'name',
  timeZone: 'time_zone',
  staleAfterMinutes: 'stale_after_minutes',
  showTomorrowFrom: 'show_tomorrow_from',
  temperatureUnit: 'temperature_unit',
  displayName: 'display_name',
  color: 'color',
  providerRef: 'provider_ref',
  lastSyncedAt: 'last_synced_at',
  lastAttemptAt: 'last_attempted_at',
  lastError: 'last_error',
  memberIds: 'member_ids',
  dashboardId: 'dashboard_id',
  width: 'width',
  height: 'height',
  orientation: 'orientation',
  grayLevels: 'gray_levels',
  pollIntervalSeconds: 'poll_interval_seconds',
  weatherStyle: 'weather_style',
  credentialHash: 'credential_hash',
  revoked: 'revoked',
  lastCheckInAt: 'last_check_in_at',
};

async function run<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

/**
 * The Store backed by Supabase. Give it a Guardian's client for Guardian operations (row-level
 * security confines them to their Household) or the service-role client for Device requests.
 */
export function createSupabaseStore(db: SupabaseClient): Store {
  const get = async <T>(table: string, id: string, map: (r: Row) => T) => {
    const row = (await run(db.from(table).select('*').eq('id', id).maybeSingle())) as Row | null;
    return row ? map(row) : null;
  };
  const list = async <T>(table: string, householdId: string, map: (r: Row) => T) =>
    ((await run(db.from(table).select('*').eq('household_id', householdId).order('created_at'))) as Row[]).map(map);
  const insert = async <T>(table: string, value: Record<string, unknown>, map: (r: Row) => T) =>
    map((await run(db.from(table).insert(columns(value, NAMES)).select('*').single())) as Row);
  const update = async (table: string, id: string, patch: Record<string, unknown>) => {
    const values = columns(patch, NAMES);
    if (Object.keys(values).length) await run(db.from(table).update(values).eq('id', id));
  };
  const remove = async (table: string, id: string) => {
    await run(db.from(table).delete().eq('id', id));
  };

  const readWeather = async (householdId: string): Promise<WeatherRecord | null> => {
    const r = (await run(db.from('household_weather').select('*').eq('household_id', householdId).maybeSingle())) as Row | null;
    if (!r) return null;
    return {
      householdId,
      latitude: r.latitude as number,
      longitude: r.longitude as number,
      days: (r.days as DailyForecast[] | null) ?? null,
      fetchedAt: date(r.fetched_at),
      attemptedAt: new Date(r.attempted_at as string),
      error: (r.last_error as string | null) ?? null,
    };
  };

  return {
    createHousehold: (h) => insert('households', h, toHousehold),
    getHousehold: (id) => get('households', id, toHousehold),
    updateHousehold: (id, patch) => update('households', id, patch),

    addMember: (m) => insert('members', m, toMember),
    getMember: (id) => get('members', id, toMember),
    listMembers: (hid) => list('members', hid, toMember),
    updateMember: (id, patch) => update('members', id, patch),
    removeMember: (id) => remove('members', id),

    addCalendar: (c) => insert('calendars', c, toCalendar),
    getCalendar: (id) => get('calendars', id, toCalendar),
    listCalendars: (hid) => list('calendars', hid, toCalendar),
    updateCalendar: (id, patch) => update('calendars', id, patch),
    removeCalendar: (id) => remove('calendars', id),
    async recordSync(calendarId, result) {
      const values =
        'events' in result
          ? { events: result.events, last_synced_at: result.at.toISOString(), last_attempted_at: result.at.toISOString(), last_error: null }
          : { last_attempted_at: result.at.toISOString(), last_error: result.error };
      await run(db.from('calendars').update(values).eq('id', calendarId));
    },
    async listEvents(calendarId) {
      const row = (await run(db.from('calendars').select('events').eq('id', calendarId).maybeSingle())) as { events: ProviderEvent[] } | null;
      return row?.events ?? [];
    },

    getWeather: readWeather,
    async recordWeather(householdId, place, result) {
      const at = result.at.toISOString();
      let values: Row;
      if ('days' in result) {
        values = { days: result.days, fetched_at: at, last_error: null };
      } else {
        // A failure keeps the last forecast, but only for the same place.
        const previous = await readWeather(householdId);
        const kept = previous && sameLocation(previous, place) ? previous : null;
        values = { days: kept?.days ?? null, fetched_at: kept?.fetchedAt?.toISOString() ?? null, last_error: result.error };
      }
      await run(
        db.from('household_weather').upsert({ household_id: householdId, latitude: place.latitude, longitude: place.longitude, attempted_at: at, ...values }),
      );
    },

    createDashboard: (d) => insert('dashboards', d, toDashboard),
    getDashboard: (id) => get('dashboards', id, toDashboard),
    listDashboards: (hid) => list('dashboards', hid, toDashboard),
    updateDashboard: (id, patch) => update('dashboards', id, patch),
    removeDashboard: (id) => remove('dashboards', id),

    createDevice: (d) => insert('devices', d, toDevice),
    getDevice: (id) => get('devices', id, toDevice),
    listDevices: (hid) => list('devices', hid, toDevice),
    async findDeviceByCredentialHash(hash) {
      const row = (await run(db.from('devices').select('*').eq('credential_hash', hash).maybeSingle())) as Row | null;
      return row ? toDevice(row) : null;
    },
    updateDevice: (id, patch) => update('devices', id, patch),
    removeDevice: (id) => remove('devices', id),

    async putRender(r) {
      await run(db.from('renders').upsert({ hash: r.hash, content: r.content }, { onConflict: 'hash', ignoreDuplicates: true }));
    },
    async getRender(hash) {
      const row = (await run(db.from('renders').select('*').eq('hash', hash).maybeSingle())) as Row | null;
      return row ? { hash: row.hash as string, content: row.content } : null;
    },
  };
}
