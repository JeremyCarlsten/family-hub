import { randomUUID } from 'node:crypto';
import type { ProviderEvent } from './calendar-provider';
import type { Calendar, Dashboard, Device, Household, Member, Render, Store } from './store';

export function createMemoryStore(): Store {
  const households = new Map<string, Household>();
  const members = new Map<string, Member>();
  const calendars = new Map<string, Calendar>();
  const events = new Map<string, ProviderEvent[]>();
  const dashboards = new Map<string, Dashboard>();
  const devices = new Map<string, Device>();
  const renders = new Map<string, Render>();

  const insert = <T extends { id: string }>(map: Map<string, T>, value: Omit<T, 'id'>): T => {
    const row = { ...value, id: randomUUID() } as T;
    map.set(row.id, row);
    return structuredClone(row);
  };

  return {
    async createHousehold(h) {
      return insert(households, h);
    },
    async getHousehold(id) {
      return structuredClone(households.get(id) ?? null);
    },
    async addMember(m) {
      return insert(members, m);
    },
    async listMembers(householdId) {
      return [...members.values()].filter((m) => m.householdId === householdId).map((m) => structuredClone(m));
    },
    async addCalendar(c) {
      return insert(calendars, c);
    },
    async listCalendars(householdId) {
      return [...calendars.values()].filter((c) => c.householdId === householdId).map((c) => structuredClone(c));
    },
    async recordSync(calendarId, result) {
      const cal = calendars.get(calendarId);
      if (!cal) return;
      if ('events' in result) {
        events.set(calendarId, structuredClone(result.events));
        cal.lastSyncedAt = result.at;
        cal.lastError = null;
      } else {
        cal.lastError = result.error;
      }
    },
    async listEvents(calendarId) {
      return structuredClone(events.get(calendarId) ?? []);
    },
    async createDashboard(d) {
      return insert(dashboards, d);
    },
    async getDashboard(id) {
      return structuredClone(dashboards.get(id) ?? null);
    },
    async createDevice(d) {
      return insert(devices, d);
    },
    async getDevice(id) {
      return structuredClone(devices.get(id) ?? null);
    },
    async listDevices(householdId) {
      return [...devices.values()].filter((d) => d.householdId === householdId).map((d) => structuredClone(d));
    },
    async findDeviceByCredentialHash(hash) {
      return structuredClone([...devices.values()].find((d) => d.credentialHash === hash) ?? null);
    },
    async updateDevice(id, patch) {
      const d = devices.get(id);
      if (d) Object.assign(d, patch);
    },
    async putRender(r) {
      renders.set(r.hash, structuredClone(r));
    },
    async getRender(hash) {
      return structuredClone(renders.get(hash) ?? null);
    },
  };
}
