import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Member } from '@/core/store';
import { env } from '@/server/env';
import { googleAccessToken, listGoogleCalendars } from '@/server/google-calendar';
import { requireGuardian } from '@/server/session';
import { serviceClient } from '@/server/supabase';
import * as act from './actions';
import { AddKindleForm, ReplaceCredentialForm } from './credential-forms';
import { PendingButton } from './pending-button';

export const dynamic = 'force-dynamic';

const input = 'rounded border border-stone-300 px-2 py-1';
const button = 'rounded bg-stone-900 px-3 py-1 text-white';
const quiet = 'text-sm underline';

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="flex flex-col gap-4 border-t border-stone-300 pt-6">
      <h2 className="text-2xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function MemberChoices({ members, selected, everyone }: { members: Member[]; selected: string[]; everyone?: boolean }) {
  return (
    <div className="flex flex-wrap gap-3">
      {everyone !== undefined && (
        <label className="flex items-center gap-1">
          <input type="checkbox" name="everyone" defaultChecked={everyone} /> Everyone
        </label>
      )}
      {members.map((m) => (
        <label key={m.id} className="flex items-center gap-1">
          <input type="checkbox" name="memberIds" value={m.id} defaultChecked={selected.includes(m.id)} /> {m.displayName}
        </label>
      ))}
    </div>
  );
}

const when = (d: Date | null, zone: string) =>
  d ? d.toLocaleString('en-US', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' }) : 'never';

export default async function HouseholdPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const { hub, householdId, db, user } = await requireGuardian();
  const { google } = await searchParams;
  const [household, members, calendars, dashboards, devices] = await Promise.all([
    hub.households.get(householdId),
    hub.members.list(householdId),
    hub.calendars.list(householdId),
    hub.dashboards.list(householdId),
    hub.devices.list(householdId),
  ]);
  if (!household) return null;
  const zone = household.timeZone;
  const { data: guardianRows } = await db.from('members').select('id, display_name, user_id').eq('household_id', householdId).not('user_id', 'is', null);
  const { data: invites } = await db.from('guardian_invites').select('email, display_name').eq('household_id', householdId);
  const { data: connection } = await db.from('calendar_connections').select('account_email').eq('user_id', user.id).eq('provider', 'google').maybeSingle();

  let googleCalendars: { id: string; name: string }[] = [];
  let googleError = false;
  if (connection) {
    try {
      googleCalendars = await listGoogleCalendars(await googleAccessToken(env.google, serviceClient(), user.id));
    } catch {
      googleError = true;
    }
  }
  const imported = new Set(calendars.map((c) => c.providerRef));
  const memberName = (id: string) => members.find((m) => m.id === id)?.displayName ?? 'removed Member';
  const dashboardName = (id: string) => dashboards.find((d) => d.id === id)?.name ?? 'unknown';

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-8 px-6 py-10">
      <header className="flex items-baseline justify-between">
        <h1 className="text-4xl font-semibold">{household.name}</h1>
        <form action="/auth/signout" method="post">
          <button className={quiet}>Sign out</button>
        </form>
      </header>

      <Section id="household" title="Household">
        <form action={act.updateHousehold} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm">Name</span>
            <input name="name" defaultValue={household.name} required className={input} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm">Time zone</span>
            <select name="timeZone" defaultValue={zone} className={input}>
              {Intl.supportedValuesOf('timeZone').map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm">Mark out of date after (minutes)</span>
            <input name="staleAfterMinutes" type="number" min={1} defaultValue={household.staleAfterMinutes} className={input} />
          </label>
          <fieldset className="flex items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-sm">Quiet hours from</span>
              <input name="quietStart" type="time" defaultValue={household.quietHours?.start ?? ''} className={input} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm">until</span>
              <input name="quietEnd" type="time" defaultValue={household.quietHours?.end ?? ''} className={input} />
            </label>
          </fieldset>
          <button className={button}>Save</button>
        </form>
        <p className="mt-2 text-sm text-stone-600">
          During quiet hours Devices don&apos;t check for changes; they update once when quiet hours end. Clear both times to update all night.
        </p>
      </Section>

      <Section id="guardians" title="Guardians">
        <ul className="flex flex-col gap-2">
          {(guardianRows ?? []).map((g) => (
            <li key={g.id} className="flex items-center gap-3">
              <span>{g.display_name}{g.user_id === user.id && ' (you)'}</span>
              {g.user_id !== user.id && (
                <form action={act.removeGuardian}>
                  <input type="hidden" name="memberId" value={g.id} />
                  <button className={quiet}>Remove sign-in</button>
                </form>
              )}
            </li>
          ))}
          {(invites ?? []).map((i) => (
            <li key={i.email} className="flex items-center gap-3 text-stone-600">
              <span>{i.display_name} ({i.email}), invited</span>
              <form action={act.cancelInvite}>
                <input type="hidden" name="email" value={i.email} />
                <button className={quiet}>Cancel</button>
              </form>
            </li>
          ))}
        </ul>
        <form action={act.inviteGuardian} className="flex flex-wrap items-end gap-3">
          <input name="displayName" placeholder="Name" required className={input} />
          <input name="email" type="email" placeholder="Email" required className={input} />
          <input name="color" type="color" defaultValue="#444444" />
          <button className={button}>Invite Guardian</button>
        </form>
        <p className="text-sm text-stone-600">The address must also be on Family Hub&apos;s invite list.</p>
      </Section>

      <Section id="members" title="Members">
        <ul className="flex flex-col gap-2">
          {members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3">
              <form action={act.updateMember} className="flex items-center gap-2">
                <input type="hidden" name="memberId" value={m.id} />
                <input name="displayName" defaultValue={m.displayName} required className={input} />
                <input name="color" type="color" defaultValue={m.color} />
                <button className={quiet}>Save</button>
              </form>
              {!(guardianRows ?? []).some((g) => g.id === m.id) && (
                <form action={act.removeMember}>
                  <input type="hidden" name="memberId" value={m.id} />
                  <button className={quiet}>Remove</button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <form action={act.addMember} className="flex items-end gap-3">
          <input name="displayName" placeholder="Name" required maxLength={60} className={input} />
          <input name="color" type="color" defaultValue="#336699" />
          <button className={button}>Add Member</button>
        </form>
        <p className="text-sm text-stone-600">Members are stored with a name and a color only.</p>
      </Section>

      <Section id="calendars" title="Calendars">
        {google === 'failed' && <p className="rounded bg-red-50 p-3 text-red-800">Connecting Google didn&apos;t work. Try again.</p>}
        {connection ? (
          <div className="flex items-center gap-3">
            <span>Google connected{connection.account_email ? ` as ${connection.account_email}` : ''}, read-only.</span>
            <form action={act.disconnectGoogle}>
              <button className={quiet}>Disconnect</button>
            </form>
          </div>
) : !env.googleConfigured ? (
          <p className="rounded bg-amber-50 p-3 text-amber-900">
            Google Calendar isn&apos;t set up on this server yet. The Operator needs to add a Google OAuth client ID and secret to the
            server&apos;s environment (see <code>.env.example</code>).
          </p>
        ) : (
          <a href="/api/google/connect" className={`${button} self-start`}>Connect Google Calendar (read-only)</a>
        )}
        {googleError && <p className="rounded bg-red-50 p-3 text-red-800">Couldn&apos;t reach your Google calendars. Try reconnecting.</p>}

        <ul className="flex flex-col gap-4">
          {calendars.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 rounded border border-stone-200 p-3">
              <div className="flex items-baseline justify-between gap-3">
                <strong>{c.name}</strong>
                <span className="text-sm text-stone-600">
                  Last synced {when(c.lastSyncedAt, zone)}
                  {c.lastError && <span className="ml-2 text-red-700">Last refresh failed: {c.lastError}</span>}
                </span>
              </div>
              <form action={act.updateCalendar} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="calendarId" value={c.id} />
                <MemberChoices members={members} selected={c.members === 'everyone' ? [] : c.members} everyone={c.members === 'everyone'} />
                <button className={quiet}>Save Members</button>
              </form>
              <div className="flex gap-4">
                <form action={act.syncCalendar}>
                  <input type="hidden" name="calendarId" value={c.id} />
                  <PendingButton className={quiet} pending="Syncing…">Sync now</PendingButton>
                </form>
                <form action={act.removeCalendar}>
                  <input type="hidden" name="calendarId" value={c.id} />
                  <button className={quiet}>Stop importing</button>
                </form>
              </div>
            </li>
          ))}
        </ul>

        {googleCalendars.length > 0 && (
          <form action={act.importCalendar} className="flex flex-col gap-3 rounded bg-stone-100 p-4">
            <h3 className="font-medium">Import a Google calendar</h3>
            <select name="calendar" className={input}>
              {googleCalendars
                .filter((g) => !imported.has(`google:${user.id}:${g.id}`))
                .map((g) => (
                  <option key={g.id} value={JSON.stringify({ id: g.id, name: g.name })}>{g.name}</option>
                ))}
            </select>
            <MemberChoices members={members} selected={[]} everyone={false} />
            <button className={`${button} self-start`}>Import</button>
          </form>
        )}
      </Section>

      <Section id="dashboards" title="Dashboards">
        <ul className="flex flex-col gap-4">
          {dashboards.map((d) => (
            <li key={d.id} className="flex flex-col gap-2 rounded border border-stone-200 p-3">
              <div className="flex items-baseline justify-between">
                <strong>{d.name}</strong>
                <Link href={`/household/preview/${d.id}`} className={quiet} target="_blank">Preview</Link>
              </div>
              <form action={act.updateDashboard} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="dashboardId" value={d.id} />
                <MemberChoices members={members} selected={d.memberIds} />
                <button className={quiet}>Save Members</button>
              </form>
              <p className="text-sm text-stone-600">Shows: {d.memberIds.map(memberName).join(', ') || 'no Members'}, plus Events for everyone.</p>
              {!devices.some((dev) => dev.dashboardId === d.id && !dev.revoked) && (
                <form action={act.removeDashboard}>
                  <input type="hidden" name="dashboardId" value={d.id} />
                  <button className={quiet}>Delete</button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <form action={act.createDashboard} className="flex flex-col gap-3 rounded bg-stone-100 p-4">
          <input name="name" placeholder="Dashboard name, e.g. Hallway" required maxLength={60} className={input} />
          <MemberChoices members={members} selected={[]} />
          <button className={`${button} self-start`}>Create Dashboard</button>
        </form>
      </Section>

      <Section id="devices" title="Devices">
        <ul className="flex flex-col gap-4">
          {devices.map((dev) => (
            <li key={dev.id} className={`flex flex-col gap-2 rounded border p-3 ${dev.revoked ? 'border-stone-200 text-stone-500' : 'border-stone-300'}`}>
              <div className="flex items-baseline justify-between">
                <strong>
                  Kindle · {dev.width}×{dev.height} {dev.orientation} · {dashboardName(dev.dashboardId)}
                </strong>
                <span className="text-sm">{dev.revoked ? 'Revoked' : `Last check-in ${when(dev.lastCheckInAt, zone)}`}</span>
              </div>
              {!dev.revoked && (
                <>
                  <form action={act.updateDevice} className="flex flex-wrap items-end gap-3">
                    <input type="hidden" name="deviceId" value={dev.id} />
                    <select name="dashboardId" defaultValue={dev.dashboardId} className={input}>
                      {dashboards.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                    <input name="pollIntervalSeconds" type="number" min={60} max={86400} defaultValue={dev.pollIntervalSeconds} className={input} />
                    <button className={quiet}>Save</button>
                  </form>
                  <ReplaceCredentialForm deviceId={dev.id} />
                  <form action={act.revokeDevice}>
                    <input type="hidden" name="deviceId" value={dev.id} />
                    <button className={quiet}>Revoke</button>
                  </form>
                </>
              )}
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-3 rounded bg-stone-100 p-4">
          <h3 className="font-medium">Add a Kindle</h3>
          <AddKindleForm dashboards={dashboards.map((d) => ({ id: d.id, name: d.name }))} />
          <Link href="/household/kindle-guide" className={quiet}>How to prepare a Kindle</Link>
        </div>
      </Section>
    </main>
  );
}
