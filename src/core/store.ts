import type { ProviderEvent } from './calendar-provider';

export interface Household {
  id: string;
  name: string;
  timeZone: string;
  /** How old a Dashboard's data may get before it is marked "may be out of date". */
  staleAfterMinutes: number;
}

export interface Member {
  id: string;
  householdId: string;
  displayName: string;
  color: string;
}

export type CalendarMembers = string[] | 'everyone';

export interface Calendar {
  id: string;
  householdId: string;
  name: string;
  providerRef: string;
  members: CalendarMembers;
  lastSyncedAt: Date | null;
  lastError: string | null;
}

export interface Dashboard {
  id: string;
  householdId: string;
  name: string;
  memberIds: string[];
}

export interface Device {
  id: string;
  householdId: string;
  dashboardId: string;
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
  grayLevels: number;
  pollIntervalSeconds: number;
  credentialHash: string;
  revoked: boolean;
  lastCheckInAt: Date | null;
}

/** A rendered Dashboard snapshot, addressed by an unguessable content hash. */
export interface Render {
  hash: string;
  content: unknown;
}

/**
 * Persistence port. The memory implementation backs tests; the Supabase implementation
 * backs production, where Household isolation is enforced by row-level security.
 */
export interface Store {
  createHousehold(h: Omit<Household, 'id'>): Promise<Household>;
  getHousehold(id: string): Promise<Household | null>;

  addMember(m: Omit<Member, 'id'>): Promise<Member>;
  listMembers(householdId: string): Promise<Member[]>;

  addCalendar(c: Omit<Calendar, 'id'>): Promise<Calendar>;
  listCalendars(householdId: string): Promise<Calendar[]>;
  recordSync(calendarId: string, result: { at: Date; events: ProviderEvent[] } | { at: Date; error: string }): Promise<void>;
  listEvents(calendarId: string): Promise<ProviderEvent[]>;

  createDashboard(d: Omit<Dashboard, 'id'>): Promise<Dashboard>;
  getDashboard(id: string): Promise<Dashboard | null>;

  createDevice(d: Omit<Device, 'id'>): Promise<Device>;
  getDevice(id: string): Promise<Device | null>;
  listDevices(householdId: string): Promise<Device[]>;
  findDeviceByCredentialHash(hash: string): Promise<Device | null>;
  updateDevice(id: string, patch: Partial<Pick<Device, 'revoked' | 'lastCheckInAt' | 'credentialHash' | 'dashboardId'>>): Promise<void>;

  putRender(r: Render): Promise<void>;
  getRender(hash: string): Promise<Render | null>;
}
