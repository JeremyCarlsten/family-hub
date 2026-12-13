'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { InvalidWidgetError, type WidgetInput } from '@/core/widgets/widget';
import { env } from '@/server/env';
import { googleCalendarRef } from '@/server/google-calendar';
import { findPlace } from '@/server/open-meteo';
import { decryptSecret } from '@/server/secrets';
import { requireGuardian } from '@/server/session';
import { serviceClient } from '@/server/supabase';

const text = (f: FormData, key: string) => String(f.get(key) ?? '').trim();
const int = (f: FormData, key: string) => Number.parseInt(text(f, key), 10);
const done = () => revalidatePath('/household');

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function updateHousehold(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  const current = await hub.households.get(householdId);
  const [start, end] = [text(f, 'quietStart'), text(f, 'quietEnd')];
  // Clearing either time turns quiet hours off; clearing the evening time shows today until midnight.
  const quietHours = HHMM.test(start) && HHMM.test(end) ? { start, end } : null;
  const showTomorrowFrom = HHMM.test(text(f, 'showTomorrowFrom')) ? text(f, 'showTomorrowFrom') : null;

  // Look the place up only when it changed; the name typed is sent to Open-Meteo.
  const place = text(f, 'weatherLocation');
  let weatherLocation = current?.weatherLocation ?? null;
  let weatherProblem: 'notfound' | 'unavailable' | null = null;
  if (!place) weatherLocation = null;
  else if (place !== weatherLocation?.name) {
    try {
      const found = await findPlace(place);
      if (found) weatherLocation = found;
      else weatherProblem = 'notfound';
    } catch {
      weatherProblem = 'unavailable';
    }
  }

  await hub.households.update(householdId, {
    name: text(f, 'name'),
    timeZone: text(f, 'timeZone'),
    staleAfterMinutes: int(f, 'staleAfterMinutes'),
    quietHours,
    showTomorrowFrom,
    weatherLocation,
    temperatureUnit: text(f, 'temperatureUnit') === 'celsius' ? 'celsius' : 'fahrenheit',
  });
  done();
  if (weatherProblem) redirect(`/household?weather=${weatherProblem}`);
}

// Guardians

export async function inviteGuardian(f: FormData) {
  const { db, householdId } = await requireGuardian();
  await db.from('guardian_invites').upsert({
    household_id: householdId,
    email: text(f, 'email').toLowerCase(),
    display_name: text(f, 'displayName'),
    color: text(f, 'color') || '#444444',
  });
  done();
}

export async function cancelInvite(f: FormData) {
  const { db, householdId } = await requireGuardian();
  await db.from('guardian_invites').delete().eq('household_id', householdId).eq('email', text(f, 'email'));
  done();
}

export async function removeGuardian(f: FormData) {
  const { db } = await requireGuardian();
  const { error } = await db.rpc('remove_guardian', { member: text(f, 'memberId') });
  if (error) throw new Error(error.message);
  done();
}

// Members

export async function addMember(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  await hub.members.add(householdId, { displayName: text(f, 'displayName'), color: text(f, 'color') });
  done();
}

export async function updateMember(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  await hub.members.update(householdId, text(f, 'memberId'), { displayName: text(f, 'displayName'), color: text(f, 'color') });
  done();
}

export async function removeMember(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  await hub.members.remove(householdId, text(f, 'memberId'));
  done();
}

// Calendars

const memberSelection = (f: FormData) => (f.get('everyone') ? 'everyone' : f.getAll('memberIds').map(String));

export async function importCalendar(f: FormData) {
  const { hub, householdId, user } = await requireGuardian();
  // JSON, not a newline-separated pair: browsers rewrite newlines in form values as CRLF.
  const { id, name } = JSON.parse(text(f, 'calendar')) as { id: string; name: string };
  await hub.calendars.connect(householdId, { providerRef: googleCalendarRef(user.id, id), name: name || id, memberIds: memberSelection(f) });
  done();
}

export async function syncCalendar(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  await hub.calendars.sync(householdId, text(f, 'calendarId'));
  done();
}

export async function updateCalendar(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  await hub.calendars.update(householdId, text(f, 'calendarId'), { memberIds: memberSelection(f) });
  done();
}

export async function removeCalendar(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  await hub.calendars.remove(householdId, text(f, 'calendarId'));
  done();
}

/** Revoke Family Hub's Google access and remove every Calendar imported through it. */
export async function disconnectGoogle() {
  const { hub, householdId, user } = await requireGuardian();
  const service = serviceClient();
  const { data } = await service.from('calendar_tokens').select('encrypted_refresh_token').eq('user_id', user.id).eq('provider', 'google').maybeSingle();
  if (data) {
    const token = decryptSecret(data.encrypted_refresh_token as string, env.google.tokenKey);
    await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }) }).catch(() => undefined);
  }
  for (const calendar of await hub.calendars.list(householdId)) {
    if (calendar.providerRef.startsWith(`google:${user.id}:`)) await hub.calendars.remove(householdId, calendar.id);
  }
  await service.from('calendar_tokens').delete().eq('user_id', user.id).eq('provider', 'google');
  await service.from('calendar_connections').delete().eq('user_id', user.id).eq('provider', 'google');
  done();
}

// Dashboards

/** Create a Dashboard with the starter Widgets and open its builder. */
export async function createDashboard(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  const dashboard = await hub.dashboards.create(householdId, { name: text(f, 'name') });
  done();
  redirect(`/household/dashboards/${dashboard.id}`);
}

/** Save the builder's Widgets; Devices show them from their next check-in. */
export async function saveDashboardWidgets(dashboardId: string, widgets: WidgetInput[]): Promise<{ ok: true } | { error: string }> {
  const { hub, householdId } = await requireGuardian();
  try {
    await hub.dashboards.update(householdId, dashboardId, { widgets });
  } catch (err) {
    return { error: err instanceof InvalidWidgetError ? err.message : 'This Dashboard could not be saved.' };
  }
  done();
  return { ok: true };
}

export async function removeDashboard(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  await hub.dashboards.remove(householdId, text(f, 'dashboardId'));
  done();
}

// Devices

export type CredentialState = { credential?: string; error?: string };

export async function createKindle(_: CredentialState, f: FormData): Promise<CredentialState> {
  const { hub, householdId } = await requireGuardian();
  try {
    const { credential } = await hub.devices.create(householdId, {
      dashboardId: text(f, 'dashboardId'),
      width: int(f, 'width'),
      height: int(f, 'height'),
      orientation: text(f, 'orientation') === 'landscape' ? 'landscape' : 'portrait',
      pollIntervalSeconds: int(f, 'pollIntervalSeconds'),
    });
    done();
    return { credential };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Could not add the Device' };
  }
}

export async function replaceCredential(_: CredentialState, f: FormData): Promise<CredentialState> {
  const { hub, householdId } = await requireGuardian();
  const { credential } = await hub.devices.replaceCredential(householdId, text(f, 'deviceId'));
  done();
  return { credential };
}

export async function updateDevice(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  await hub.devices.update(householdId, text(f, 'deviceId'), { dashboardId: text(f, 'dashboardId'), pollIntervalSeconds: int(f, 'pollIntervalSeconds') });
  done();
}

export async function revokeDevice(f: FormData) {
  const { hub, householdId } = await requireGuardian();
  await hub.devices.revoke(householdId, text(f, 'deviceId'));
  done();
}
