import Link from 'next/link';
import type { Device, Household, Member } from '@/core/store';
import { nextPollSeconds } from '@/core/polling';
import { env } from '@/server/env';
import { googleAccessToken, listGoogleCalendars } from '@/server/google-calendar';
import { requireGuardian } from '@/server/session';
import { serviceClient } from '@/server/supabase';
import * as act from './actions';
import { choicesOf, type DashboardChoices } from './dashboard-form';
import { AddKindleForm, ReplaceCredentialForm } from './credential-forms';
import { PendingButton } from './pending-button';
import { TabBar } from './tab-bar';
import { AddPanel, colorInput, danger, Field, Hint, input, List, Notice, PanelHeader, Pill, primary, quiet, Row, secondary, Swatch } from './ui';

export const dynamic = 'force-dynamic';

const TABS = [
  { id: 'household', label: 'Household' },
  { id: 'members', label: 'Members' },
  { id: 'calendars', label: 'Calendars' },
  { id: 'dashboards', label: 'Dashboards' },
  { id: 'devices', label: 'Devices' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/**
 * A Dashboard's Weather Style, sized to sit in a row of fields.
 * Every `<select defaultValue>` on this page is keyed by its saved value: React resets a form after its
 * action, and a select only takes its first `defaultValue`, so without the key it snaps back to the
 * value it was loaded with and the next Save writes that stale value back.
 */
function WeatherStyleChoice({ selected }: { selected: DashboardChoices['weather'] }) {
  return (
    <label className="flex items-center gap-2 text-sm text-stone-700">
      Weather
      <select key={selected} name="weatherStyle" defaultValue={selected} className={input}>
        <option value="forecast">Forecast: high, low and conditions</option>
        <option value="right-now">Right now: temperature and feels-like</option>
        <option value="off">Off</option>
      </select>
    </label>
  );
}

function MemberChoices({ members, selected, everyone }: { members: Member[]; selected: string[]; everyone?: boolean }) {
  const chip =
    'flex h-8 cursor-pointer select-none items-center gap-2 rounded-full border border-stone-300 bg-white px-3 text-sm text-stone-700 transition-colors hover:border-stone-400 has-checked:border-stone-900 has-checked:bg-stone-900 has-checked:text-white has-focus-visible:ring-2 has-focus-visible:ring-stone-900/30';
  return (
    <div className="flex flex-wrap gap-2">
      {everyone !== undefined && (
        <label className={chip}>
          <input type="checkbox" name="everyone" defaultChecked={everyone} className="sr-only" />
          Everyone
        </label>
      )}
      {members.map((m) => (
        <label key={m.id} className={chip}>
          <input type="checkbox" name="memberIds" value={m.id} defaultChecked={selected.includes(m.id)} className="sr-only" />
          <Swatch color={m.color} size="sm" />
          {m.displayName}
        </label>
      ))}
    </div>
  );
}

const absolute = (d: Date, zone: string) => d.toLocaleString('en-US', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' });

/** "just now", "12 min ago", "3 h ago", or a date once it's more than a day old. */
function ago(d: Date, now: Date, zone: string) {
  const minutes = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  return absolute(d, zone);
}

/** A Device is overdue once it has missed the check-in its last response asked for, with some slack. */
function overdue(dev: Device, household: Household, now: Date) {
  if (!dev.lastCheckInAt) return false;
  const expected = nextPollSeconds({
    now: dev.lastCheckInAt,
    timeZone: household.timeZone,
    quietHours: household.quietHours,
    intervalSeconds: dev.pollIntervalSeconds,
    refreshing: false,
  });
  return now.getTime() - dev.lastCheckInAt.getTime() > (expected + 2 * dev.pollIntervalSeconds) * 1000;
}

const every = (seconds: number) => (seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`);

export default async function HouseholdPage({ searchParams }: { searchParams: Promise<{ google?: string; tab?: string; weather?: string }> }) {
  const { hub, householdId, db, user } = await requireGuardian();
  const { google, tab: requested, weather } = await searchParams;
  const tab: Tab = TABS.some((t) => t.id === requested) ? (requested as Tab) : 'household';
  const [household, members, calendars, dashboards, devices] = await Promise.all([
    hub.households.get(householdId),
    hub.members.list(householdId),
    hub.calendars.list(householdId),
    hub.dashboards.list(householdId),
    hub.devices.list(householdId),
  ]);
  if (!household) return null;
  const zone = household.timeZone;
  const now = new Date();
  const { data: guardianRows } = await db.from('members').select('id, display_name, user_id').eq('household_id', householdId).not('user_id', 'is', null);
  const { data: invites } = await db.from('guardian_invites').select('email, display_name').eq('household_id', householdId);
  const { data: connection } = await db.from('calendar_connections').select('account_email').eq('user_id', user.id).eq('provider', 'google').maybeSingle();

  let googleCalendars: { id: string; name: string }[] = [];
  let googleError = false;
  if (connection && tab === 'calendars') {
    try {
      googleCalendars = await listGoogleCalendars(await googleAccessToken(env.google, serviceClient(), user.id));
    } catch {
      googleError = true;
    }
  }
  const imported = new Set(calendars.map((c) => c.providerRef));
  const importable = googleCalendars.filter((g) => !imported.has(`google:${user.id}:${g.id}`));
  const guardianIds = new Set((guardianRows ?? []).map((g) => g.id));
  const memberById = new Map(members.map((m) => [m.id, m]));
  const dashboardName = (id: string) => dashboards.find((d) => d.id === id)?.name ?? 'an unknown Dashboard';
  const activeDevices = devices.filter((d) => !d.revoked);

  const counts: Partial<Record<Tab, number>> = {
    members: members.length,
    calendars: calendars.length,
    dashboards: dashboards.length,
    devices: activeDevices.length,
  };
  const problems: Partial<Record<Tab, string>> = {};
  if (calendars.some((c) => c.lastError)) problems.calendars = 'A Calendar failed to refresh';
  if (activeDevices.some((d) => overdue(d, household, now))) problems.devices = 'A Device has stopped checking in';

  return (
    <div className="min-h-dvh">
      <header className="border-b border-stone-200 bg-white/70">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-5 pt-8 sm:px-8">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-3xl font-semibold tracking-tight text-stone-900 text-balance">{household.name}</h1>
              <p className="text-sm text-stone-600">
                {zone.replaceAll('_', ' ')} · {members.length} {members.length === 1 ? 'Member' : 'Members'} · {activeDevices.length}{' '}
                {activeDevices.length === 1 ? 'Device' : 'Devices'}
              </p>
            </div>
            <form action="/auth/signout" method="post">
              <button className={`${quiet} whitespace-nowrap`}>Sign out</button>
            </form>
          </div>
          <TabBar>
            {TABS.map((t) => {
              const current = t.id === tab;
              return (
                <Link
                  key={t.id}
                  href={t.id === 'household' ? '/household' : `/household?tab=${t.id}`}
                  aria-current={current ? 'page' : undefined}
                  className={`flex shrink-0 items-center gap-2 border-b-2 px-2.5 pb-3 sm:px-3 pt-1 text-[15px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/30 ${
                    current ? 'border-stone-900 text-stone-900' : 'border-transparent text-stone-600 hover:border-stone-300 hover:text-stone-900'
                  }`}
                >
                  {t.label}
                  {counts[t.id] !== undefined && (
                    <span className={`rounded-full px-1.5 text-xs tabular-nums ${current ? 'bg-stone-900 text-white' : 'bg-stone-200 text-stone-700'}`}>
                      {counts[t.id]}
                    </span>
                  )}
                  {problems[t.id] && (
                    <span className="size-2 rounded-full bg-red-600" title={problems[t.id]}>
                      <span className="sr-only">{problems[t.id]}</span>
                    </span>
                  )}
                </Link>
              );
            })}
          </TabBar>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-8 px-5 py-8 sm:px-8 sm:py-10">
        {tab === 'household' && (
          <>
            <section className="flex flex-col gap-5">
              <PanelHeader title="Settings">Where you live decides what &ldquo;today&rdquo; means on every Dashboard.</PanelHeader>
              <form action={act.updateHousehold} className="flex flex-col gap-5 rounded-lg border border-stone-200 bg-white p-4 shadow-[0_1px_2px_rgb(28_25_23/0.04)] sm:p-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Household name">
                    <input name="name" defaultValue={household.name} required className={input} />
                  </Field>
                  <Field label="Time zone">
                    <select key={zone} name="timeZone" defaultValue={zone} className={input}>
                      {Intl.supportedValuesOf('timeZone').map((z) => (
                        <option key={z}>{z}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Mark out of date after (minutes)">
                    <input name="staleAfterMinutes" type="number" min={1} defaultValue={household.staleAfterMinutes} className={input} />
                  </Field>
                  <fieldset className="flex flex-col gap-1.5">
                    <legend className="mb-1.5 text-[13px] font-medium text-stone-700">Quiet hours</legend>
                    <div className="flex items-center gap-2">
                      <input name="quietStart" type="time" aria-label="Quiet hours start" defaultValue={household.quietHours?.start ?? ''} className={`${input} flex-1`} />
                      <span className="text-sm text-stone-600">to</span>
                      <input name="quietEnd" type="time" aria-label="Quiet hours end" defaultValue={household.quietHours?.end ?? ''} className={`${input} flex-1`} />
                    </div>
                  </fieldset>
                </div>
                <Hint>Devices don&apos;t check for changes during quiet hours and update once when they end. Clear both times to update all night.</Hint>

                <div className="grid gap-4 border-t border-stone-200 pt-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
                  <Field label="Show tomorrow from">
                    <input name="showTomorrowFrom" type="time" defaultValue={household.showTomorrowFrom ?? ''} className={input} />
                  </Field>
                  <Field label="Weather for">
                    <input
                      name="weatherLocation"
                      defaultValue={household.weatherLocation?.name ?? ''}
                      placeholder="Town, city or US ZIP code"
                      className={input}
                    />
                  </Field>
                  <Field label="Temperatures in">
                    <select key={household.temperatureUnit} name="temperatureUnit" defaultValue={household.temperatureUnit} className={input}>
                      <option value="fahrenheit">°F</option>
                      <option value="celsius">°C</option>
                    </select>
                  </Field>
                </div>
                {weather === 'notfound' && <Notice tone="warn">Couldn&apos;t find that place. Try adding the state or country.</Notice>}
                {weather === 'unavailable' && <Notice tone="bad">Couldn&apos;t reach the weather service to look that place up. Try again later.</Notice>}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-4">
                  <Hint>
                    In the evening, Dashboards switch to tomorrow at this time; clear it to show today until midnight. The weather place
                    can be a town or a US ZIP code; it is looked up and forecast by Open-Meteo, which receives only what you type and
                    its coordinates. Leave it empty for no
                    weather.
                  </Hint>
                  <button className={primary}>Save settings</button>
                </div>
              </form>
            </section>

            <section className="flex flex-col gap-5">
              <PanelHeader title="Guardians">Guardians sign in and manage the Household. Everyone has the same rights.</PanelHeader>
              <List empty="No Guardians yet.">
                {[
                  ...(guardianRows ?? []).map((g) => (
                    <Row key={g.id}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="flex items-center gap-2.5 font-medium text-stone-900">
                          <Swatch color={memberById.get(g.id)?.color ?? '#78716c'} />
                          {g.display_name}
                          {g.user_id === user.id && <Pill tone="neutral">You</Pill>}
                        </span>
                        {g.user_id !== user.id && (
                          <form action={act.removeGuardian}>
                            <input type="hidden" name="memberId" value={g.id} />
                            <button className={danger}>Remove sign-in</button>
                          </form>
                        )}
                      </div>
                    </Row>
                  )),
                  ...(invites ?? []).map((i) => (
                    <Row key={i.email}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="flex flex-wrap items-center gap-2.5 text-stone-700">
                          <span className="font-medium text-stone-900">{i.display_name}</span>
                          <span className="text-sm">{i.email}</span>
                          <Pill tone="warn">Invited</Pill>
                        </span>
                        <form action={act.cancelInvite}>
                          <input type="hidden" name="email" value={i.email} />
                          <button className={quiet}>Cancel invite</button>
                        </form>
                      </div>
                    </Row>
                  )),
                ]}
              </List>
              <AddPanel title="Invite a Guardian">
                <form action={act.inviteGuardian} className="flex flex-wrap items-end gap-3">
                  <Field label="Name">
                    <input name="displayName" required className={input} />
                  </Field>
                  <Field label="Email" className="min-w-56 flex-1">
                    <input name="email" type="email" required className={input} />
                  </Field>
                  <Field label="Color">
                    <input name="color" type="color" defaultValue="#444444" className={colorInput} />
                  </Field>
                  <button className={primary}>Send invite</button>
                </form>
                <Hint>The address must also be on Family Hub&apos;s invite list.</Hint>
              </AddPanel>
            </section>
          </>
        )}

        {tab === 'members' && (
          <section className="flex flex-col gap-5">
            <PanelHeader title="Members">Everyone who can appear on a Dashboard. Each Member is just a name and a color.</PanelHeader>
            <List empty="No Members yet. Add the people in your Household below.">
              {members.map((m) => (
                <Row key={m.id}>
                  <div className="flex flex-wrap items-center gap-3">
                    <form action={act.updateMember} className="flex flex-1 flex-wrap items-center gap-2">
                      <input type="hidden" name="memberId" value={m.id} />
                      <input name="color" type="color" defaultValue={m.color} aria-label={`${m.displayName}'s color`} className={colorInput} />
                      <input name="displayName" defaultValue={m.displayName} required maxLength={60} aria-label="Name" className={`${input} min-w-40 flex-1 sm:max-w-xs`} />
                      <button className={secondary}>Save</button>
                    </form>
                    {guardianIds.has(m.id) ? (
                      <Pill tone="neutral">Guardian</Pill>
                    ) : (
                      <form action={act.removeMember}>
                        <input type="hidden" name="memberId" value={m.id} />
                        <button className={danger}>Remove</button>
                      </form>
                    )}
                  </div>
                </Row>
              ))}
            </List>
            <AddPanel title="Add a Member">
              <form action={act.addMember} className="flex flex-wrap items-end gap-3">
                <Field label="Name" className="min-w-48 flex-1 sm:max-w-xs">
                  <input name="displayName" required maxLength={60} className={input} />
                </Field>
                <Field label="Color">
                  <input name="color" type="color" defaultValue="#336699" className={colorInput} />
                </Field>
                <button className={primary}>Add Member</button>
              </form>
            </AddPanel>
          </section>
        )}

        {tab === 'calendars' && (
          <section className="flex flex-col gap-5">
            <PanelHeader title="Calendars">
              Imported read-only from Google. Choose whose Events each Calendar holds; they refresh every 15 minutes while a Device is checking in.
            </PanelHeader>
            {google === 'failed' && <Notice tone="bad">Connecting Google didn&apos;t work. Try again.</Notice>}
            {googleError && <Notice tone="bad">Couldn&apos;t reach your Google calendars. Try disconnecting and connecting again.</Notice>}
            {!connection && !env.googleConfigured && (
              <Notice tone="warn">
                Google Calendar isn&apos;t set up on this server yet. The Operator needs to add a Google OAuth client ID and secret to the
                server&apos;s environment (see <code>.env.example</code>).
              </Notice>
            )}

            <List empty="No Calendars yet. Connect Google, then import the calendars your Household uses.">
              {calendars.map((c) => (
                <Row key={c.id}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="font-medium text-stone-900">{c.name}</span>
                    {c.lastError ? (
                      <Pill tone="bad">Refresh failed</Pill>
                    ) : c.lastSyncedAt ? (
                      <Pill tone="ok">Synced {ago(c.lastSyncedAt, now, zone)}</Pill>
                    ) : (
                      <Pill tone="neutral">Not synced yet</Pill>
                    )}
                  </div>
                  {c.lastError && (
                    <p className="text-sm text-red-800">
                      {c.lastError}
                      {c.lastSyncedAt && <span className="text-stone-600"> · last good sync {ago(c.lastSyncedAt, now, zone)}</span>}
                    </p>
                  )}
                  <form action={act.updateCalendar} className="flex flex-wrap items-center gap-3">
                    <input type="hidden" name="calendarId" value={c.id} />
                    <MemberChoices members={members} selected={c.members === 'everyone' ? [] : c.members} everyone={c.members === 'everyone'} />
                    <button className={secondary}>Save</button>
                  </form>
                  <div className="-ml-2 flex flex-wrap gap-1">
                    <form action={act.syncCalendar}>
                      <input type="hidden" name="calendarId" value={c.id} />
                      <PendingButton className={quiet} pending="Syncing…">Sync now</PendingButton>
                    </form>
                    <form action={act.removeCalendar}>
                      <input type="hidden" name="calendarId" value={c.id} />
                      <button className={danger}>Stop importing</button>
                    </form>
                  </div>
                </Row>
              ))}
            </List>

            {connection ? (
              <AddPanel title="Import a Google calendar">
                {importable.length > 0 ? (
                  <form action={act.importCalendar} className="flex flex-col gap-4">
                    <Field label="Calendar" className="sm:max-w-sm">
                      <select name="calendar" className={input}>
                        {importable.map((g) => (
                          <option key={g.id} value={JSON.stringify({ id: g.id, name: g.name })}>{g.name}</option>
                        ))}
                      </select>
                    </Field>
                    <fieldset className="flex flex-col gap-2">
                      <legend className="mb-2 text-[13px] font-medium text-stone-700">Whose Events are these?</legend>
                      <MemberChoices members={members} selected={[]} everyone={false} />
                    </fieldset>
                    <button className={`${primary} self-start`}>Import</button>
                  </form>
                ) : (
                  !googleError && <Hint>Every calendar in your Google account is already imported.</Hint>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-300/70 pt-3 text-sm text-stone-600">
                  <span>Google connected{connection.account_email ? ` as ${connection.account_email}` : ''}, read-only.</span>
                  <form action={act.disconnectGoogle}>
                    <button className={danger}>Disconnect Google</button>
                  </form>
                </div>
              </AddPanel>
            ) : (
              env.googleConfigured && (
                <AddPanel title="Connect Google Calendar">
                  <Hint>Family Hub asks for read-only access. It can never change your calendars.</Hint>
                  <a href="/api/google/connect" className={`${primary} self-start`}>Connect Google Calendar</a>
                </AddPanel>
              )
            )}
          </section>
        )}

        {tab === 'dashboards' && (
          <section className="flex flex-col gap-5">
            <PanelHeader title="Dashboards">A Dashboard is what a screen shows: today&apos;s Events for the Members you choose, plus Events for everyone.</PanelHeader>
            <List empty="No Dashboards yet. Create one below, then add a Device to show it.">
              {dashboards.map((d) => {
                const choices = choicesOf(d);
                const shownOn = activeDevices.filter((dev) => dev.dashboardId === d.id).length;
                return (
                  <Row key={d.id}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="flex items-center gap-2.5">
                        <span className="font-medium text-stone-900">{d.name}</span>
                        <Pill tone="neutral">{shownOn === 0 ? 'Not on a Device' : `On ${shownOn} ${shownOn === 1 ? 'Device' : 'Devices'}`}</Pill>
                        {choices.weather === 'off' && <Pill tone="neutral">No weather</Pill>}
                      </span>
                      <Link href={`/household/preview/${d.id}`} target="_blank" className={secondary}>
                        Preview
                      </Link>
                    </div>
                    <form action={act.updateDashboard} className="flex flex-wrap items-center gap-3">
                      <input type="hidden" name="dashboardId" value={d.id} />
                      <MemberChoices members={members} selected={choices.memberIds} />
                      <WeatherStyleChoice selected={choices.weather} />
                      <button className={secondary}>Save</button>
                    </form>
                    {shownOn === 0 && (
                      <form action={act.removeDashboard} className="-ml-2">
                        <input type="hidden" name="dashboardId" value={d.id} />
                        <button className={danger}>Delete Dashboard</button>
                      </form>
                    )}
                  </Row>
                );
              })}
            </List>
            <AddPanel title="Create a Dashboard">
              <form action={act.createDashboard} className="flex flex-col gap-4">
                <Field label="Name" className="sm:max-w-sm">
                  <input name="name" placeholder="e.g. Hallway" required maxLength={60} className={input} />
                </Field>
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-2 text-[13px] font-medium text-stone-700">Members shown</legend>
                  <MemberChoices members={members} selected={[]} />
                </fieldset>
                <WeatherStyleChoice selected="forecast" />
                <button className={`${primary} self-start`}>Create Dashboard</button>
              </form>
            </AddPanel>
          </section>
        )}

        {tab === 'devices' && (
          <section className="flex flex-col gap-5">
            <PanelHeader
              title="Devices"
              action={
                <Link href="/household/kindle-guide" className={secondary}>
                  How to prepare a Kindle
                </Link>
              }
            >
              Screens that show a Dashboard. Each one checks in on its own schedule with its own credential.
            </PanelHeader>
            <List empty="No Devices yet. Add a Kindle below.">
              {devices.map((dev) => (
                <Row key={dev.id} muted={dev.revoked}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="flex flex-col">
                      <span className={`font-medium ${dev.revoked ? '' : 'text-stone-900'}`}>Kindle showing {dashboardName(dev.dashboardId)}</span>
                      <span className="text-sm text-stone-600">
                        {dev.width}×{dev.height} {dev.orientation} · checks every {every(dev.pollIntervalSeconds)}
                      </span>
                    </span>
                    {dev.revoked ? (
                      <Pill tone="neutral">Revoked</Pill>
                    ) : !dev.lastCheckInAt ? (
                      <Pill tone="warn">Never checked in</Pill>
                    ) : overdue(dev, household, now) ? (
                      <Pill tone="bad">Last seen {ago(dev.lastCheckInAt, now, zone)}</Pill>
                    ) : (
                      <Pill tone="ok">Checked in {ago(dev.lastCheckInAt, now, zone)}</Pill>
                    )}
                  </div>
                  {!dev.revoked && (
                    <>
                      <form action={act.updateDevice} className="flex flex-wrap items-end gap-3">
                        <input type="hidden" name="deviceId" value={dev.id} />
                        <Field label="Dashboard">
                          <select key={dev.dashboardId} name="dashboardId" defaultValue={dev.dashboardId} className={input}>
                            {dashboards.map((d) => (
                              <option key={d.id} value={d.id}>{d.name}</option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Check every (seconds)">
                          <input name="pollIntervalSeconds" type="number" min={60} max={86400} defaultValue={dev.pollIntervalSeconds} className={`${input} w-32`} />
                        </Field>
                        <button className={secondary}>Save</button>
                      </form>
                      <div className="-ml-2 flex flex-wrap items-start gap-1">
                        <ReplaceCredentialForm deviceId={dev.id} />
                        <form action={act.revokeDevice}>
                          <input type="hidden" name="deviceId" value={dev.id} />
                          <button className={danger}>Revoke</button>
                        </form>
                      </div>
                    </>
                  )}
                </Row>
              ))}
            </List>
            <AddPanel title="Add a Kindle">
              {dashboards.length === 0 ? (
                <Hint>
                  Create a <Link href="/household?tab=dashboards" className="font-medium text-stone-900 underline underline-offset-2">Dashboard</Link> first; every Device shows one.
                </Hint>
              ) : (
                <AddKindleForm dashboards={dashboards.map((d) => ({ id: d.id, name: d.name }))} />
              )}
            </AddPanel>
          </section>
        )}
      </main>
    </div>
  );
}
