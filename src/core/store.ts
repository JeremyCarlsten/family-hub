import type { ProviderEvent } from './calendar-provider';
import type { DailyForecast, TemperatureUnit, WeatherLocation, WeatherRecord, WeatherStyle } from './weather';

export interface Household {
  id: string;
  name: string;
  timeZone: string;
  /** How old a Dashboard's data may get before it is marked "may be out of date". */
  staleAfterMinutes: number;
  /** Local times ("HH:mm") between which Devices sleep instead of polling; null polls all night. */
  quietHours: QuietHours | null;
  /** Local time ("HH:mm") from which Dashboards show tomorrow instead of today; null shows today until midnight. */
  showTomorrowFrom: string | null;
  /** Where Dashboards get their forecast; null shows no weather. */
  weatherLocation: WeatherLocation | null;
  temperatureUnit: TemperatureUnit;
}

export interface QuietHours {
  start: string;
  end: string;
}

export interface Member {
  id: string;
  householdId: string;
  displayName: string;
  color: string;
  /** The Member signs in as a Guardian. Guardians are created and removed only through sign-in flows. */
  isGuardian?: boolean;
}

export type CalendarMembers = string[] | 'everyone';

export interface Calendar {
  id: string;
  householdId: string;
  name: string;
  providerRef: string;
  members: CalendarMembers;
  lastSyncedAt: Date | null;
  /** The last refresh attempt, successful or not. */
  lastAttemptAt: Date | null;
  lastError: string | null;
}

export interface Dashboard {
  id: string;
  householdId: string;
  name: string;
  memberIds: string[];
  /** How the Household's weather shows (when it has a place set). */
  weatherStyle: WeatherStyle;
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

type New<T> = Omit<T, 'id'>;
type Patch<T> = Partial<Omit<T, 'id' | 'householdId'>>;

/**
 * Persistence port. The memory implementation backs tests; the Supabase implementation
 * backs production, where Household isolation is also enforced by row-level security.
 */
export interface Store {
  createHousehold(h: New<Household>): Promise<Household>;
  getHousehold(id: string): Promise<Household | null>;
  updateHousehold(id: string, patch: Patch<Household>): Promise<void>;

  addMember(m: New<Member>): Promise<Member>;
  getMember(id: string): Promise<Member | null>;
  listMembers(householdId: string): Promise<Member[]>;
  updateMember(id: string, patch: Patch<Member>): Promise<void>;
  removeMember(id: string): Promise<void>;

  addCalendar(c: New<Calendar>): Promise<Calendar>;
  getCalendar(id: string): Promise<Calendar | null>;
  listCalendars(householdId: string): Promise<Calendar[]>;
  updateCalendar(id: string, patch: Patch<Calendar>): Promise<void>;
  removeCalendar(id: string): Promise<void>;
  /** Record a refresh: a success replaces the Calendar's Events; a failure keeps them. */
  recordSync(calendarId: string, result: { at: Date; events: ProviderEvent[] } | { at: Date; error: string }): Promise<void>;
  listEvents(calendarId: string): Promise<ProviderEvent[]>;

  getWeather(householdId: string): Promise<WeatherRecord | null>;
  /** Record a forecast refresh for a place: a success replaces the forecast; a failure keeps it if the place is unchanged. */
  recordWeather(
    householdId: string,
    place: { latitude: number; longitude: number },
    result: { at: Date; days: DailyForecast[] } | { at: Date; error: string },
  ): Promise<void>;

  createDashboard(d: New<Dashboard>): Promise<Dashboard>;
  getDashboard(id: string): Promise<Dashboard | null>;
  listDashboards(householdId: string): Promise<Dashboard[]>;
  updateDashboard(id: string, patch: Patch<Dashboard>): Promise<void>;
  removeDashboard(id: string): Promise<void>;

  createDevice(d: New<Device>): Promise<Device>;
  getDevice(id: string): Promise<Device | null>;
  listDevices(householdId: string): Promise<Device[]>;
  findDeviceByCredentialHash(hash: string): Promise<Device | null>;
  updateDevice(id: string, patch: Patch<Device>): Promise<void>;
  removeDevice(id: string): Promise<void>;

  putRender(r: Render): Promise<void>;
  getRender(hash: string): Promise<Render | null>;
}
