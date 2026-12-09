import { randomUUID } from 'node:crypto';
import type { ProviderEvent } from './calendar-provider';
import type { Calendar, Dashboard, Device, Household, Member, Render, Store } from './store';
import { sameLocation, type WeatherRecord } from './weather';

function table<T extends { id: string }>() {
  const rows = new Map<string, T>();
  return {
    async insert(value: Omit<T, 'id'>): Promise<T> {
      const row = { ...value, id: randomUUID() } as T;
      rows.set(row.id, row);
      return structuredClone(row);
    },
    async get(id: string): Promise<T | null> {
      return structuredClone(rows.get(id) ?? null);
    },
    async where(pred: (row: T) => boolean): Promise<T[]> {
      return [...rows.values()].filter(pred).map((r) => structuredClone(r));
    },
    async update(id: string, patch: Partial<T>): Promise<void> {
      const row = rows.get(id);
      if (row) Object.assign(row, structuredClone(patch));
    },
    async remove(id: string): Promise<void> {
      rows.delete(id);
    },
  };
}

export function createMemoryStore(): Store {
  const households = table<Household>();
  const members = table<Member>();
  const calendars = table<Calendar>();
  const dashboards = table<Dashboard>();
  const devices = table<Device>();
  const events = new Map<string, ProviderEvent[]>();
  const renders = new Map<string, Render>();
  const weather = new Map<string, WeatherRecord>();
  const inHousehold = (householdId: string) => (row: { householdId: string }) => row.householdId === householdId;

  return {
    createHousehold: households.insert,
    getHousehold: households.get,
    updateHousehold: households.update,

    addMember: members.insert,
    getMember: members.get,
    listMembers: (householdId) => members.where(inHousehold(householdId)),
    updateMember: members.update,
    removeMember: members.remove,

    addCalendar: calendars.insert,
    getCalendar: calendars.get,
    listCalendars: (householdId) => calendars.where(inHousehold(householdId)),
    updateCalendar: calendars.update,
    async removeCalendar(id) {
      await calendars.remove(id);
      events.delete(id);
    },
    async recordSync(calendarId, result) {
      if ('events' in result) {
        events.set(calendarId, structuredClone(result.events));
        await calendars.update(calendarId, { lastSyncedAt: result.at, lastAttemptAt: result.at, lastError: null });
      } else {
        await calendars.update(calendarId, { lastAttemptAt: result.at, lastError: result.error });
      }
    },
    async listEvents(calendarId) {
      return structuredClone(events.get(calendarId) ?? []);
    },

    async getWeather(householdId) {
      return structuredClone(weather.get(householdId) ?? null);
    },
    async recordWeather(householdId, place, result) {
      const previous = weather.get(householdId);
      const kept = previous && sameLocation(previous, place) ? previous : null;
      weather.set(householdId, {
        householdId,
        ...place,
        days: 'days' in result ? structuredClone(result.days) : (kept?.days ?? null),
        fetchedAt: 'days' in result ? result.at : (kept?.fetchedAt ?? null),
        attemptedAt: result.at,
        error: 'error' in result ? result.error : null,
      });
    },

    createDashboard: dashboards.insert,
    getDashboard: dashboards.get,
    listDashboards: (householdId) => dashboards.where(inHousehold(householdId)),
    updateDashboard: dashboards.update,
    removeDashboard: dashboards.remove,

    createDevice: devices.insert,
    getDevice: devices.get,
    listDevices: (householdId) => devices.where(inHousehold(householdId)),
    async findDeviceByCredentialHash(hash) {
      return (await devices.where((d) => d.credentialHash === hash))[0] ?? null;
    },
    updateDevice: devices.update,
    removeDevice: devices.remove,

    async putRender(r) {
      renders.set(r.hash, structuredClone(r));
    },
    async getRender(hash) {
      return structuredClone(renders.get(hash) ?? null);
    },
  };
}
