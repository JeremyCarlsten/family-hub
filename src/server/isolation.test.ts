/**
 * Household isolation against a real local Supabase (row-level security, invite-only sign-up).
 * Run `supabase start`, then `pnpm test:db`, which passes the local URL and keys in.
 */
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createHub } from '@/core/hub';
import { FakeCalendarProvider, FakeWeatherProvider, FixedClock, poll, pollDashboardHtml, converted } from '@/core/test-support';
import { createSupabaseStore } from './supabase-store';

const url = process.env.SUPABASE_TEST_URL;
const anonKey = process.env.SUPABASE_TEST_ANON_KEY ?? '';
const serviceKey = process.env.SUPABASE_TEST_SERVICE_KEY ?? '';

const service = () => createClient(url!, serviceKey, { auth: { persistSession: false } });

function hubOver(db: SupabaseClient, calendars = new FakeCalendarProvider()) {
  return {
    calendars,
    hub: createHub({
      store: createSupabaseStore(db),
      clock: new FixedClock(new Date('2026-12-08T15:00:00Z')),
      calendarProvider: calendars,
      weatherProvider: new FakeWeatherProvider(),
      renderSecret: 'test-render-secret',
      defer: () => undefined,
    }),
  };
}

/** A new invited Guardian with their own Household, signed in. */
async function guardian(name: string) {
  const email = `${name.toLowerCase()}-${randomUUID()}@example.test`;
  const password = randomUUID();
  await service().from('allowed_emails').insert({ email });
  const created = await service().auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const db = createClient(url!, anonKey, { auth: { persistSession: false } });
  const signedIn = await db.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  const { data: householdId, error } = await db.rpc('create_household', { household_name: `${name}'s`, tz: 'America/Chicago', guardian_name: name });
  if (error) throw error;
  return { db, householdId: householdId as string, ...hubOver(db) };
}

describe.skipIf(!url)('Household isolation (local Supabase)', () => {
  it('refuses sign-up for an email that is not invited', async () => {
    const email = `stranger-${randomUUID()}@example.test`;
    const { error } = await service().auth.admin.createUser({ email, password: randomUUID(), email_confirm: true });
    expect(error?.message).toMatch(/database error/i);

    // The same address succeeds once the Operator allows it, so the trigger is what refused it.
    await service().from('allowed_emails').insert({ email });
    const allowed = await service().auth.admin.createUser({ email, password: randomUUID(), email_confirm: true });
    expect(allowed.error).toBeNull();
  });

  it("keeps each Guardian inside their own Household", async () => {
    const a = await guardian('Avery');
    const b = await guardian('Blake');
    const bMember = await b.hub.members.add(b.householdId, { displayName: 'Blake kid', color: '#123456' });

    expect(await a.hub.members.list(b.householdId)).toEqual([]);
    expect(await a.hub.households.get(b.householdId)).toBeNull();
    await expect(a.hub.members.update(b.householdId, bMember.id, { displayName: 'Hacked' })).rejects.toThrow();

    // Even writing straight to the table is refused by row-level security.
    await a.db.from('members').update({ display_name: 'Hacked' }).eq('id', bMember.id);
    const { data } = await b.db.from('members').select('display_name').eq('id', bMember.id).single();
    expect(data?.display_name).toBe('Blake kid');

    const { error } = await a.db.from('members').insert({ household_id: b.householdId, display_name: 'Intruder', color: '#000000' });
    expect(error).not.toBeNull();
  });

  it('never lets a Guardian read tokens, renders or the allowlist', async () => {
    const a = await guardian('Casey');
    for (const table of ['calendar_tokens', 'renders', 'allowed_emails']) {
      const { data } = await a.db.from(table).select('*');
      expect(data ?? []).toEqual([]);
    }
  });

  it('stops a Guardian from making themselves a Guardian of another Household', async () => {
    const a = await guardian('Drew');
    const b = await guardian('Emery');
    const { data: user } = await a.db.auth.getUser();
    const { error } = await a.db.from('members').insert({ household_id: a.householdId, display_name: 'Me again', color: '#000000', user_id: user.user!.id });
    expect(error).not.toBeNull();
    expect(await a.hub.members.list(b.householdId)).toEqual([]);
  });

  it('keeps at least one Guardian: their Member row cannot be deleted directly', async () => {
    const a = await guardian('Harper');
    const [self] = await a.hub.members.list(a.householdId);
    await expect(a.hub.members.remove(a.householdId, self.id)).rejects.toThrow();
    const { error } = await a.db.from('members').delete().eq('id', self.id);
    expect(error).not.toBeNull();
    expect(await a.hub.members.list(a.householdId)).toHaveLength(1);
  });

  it("gives a Device only its own Household's Dashboard", async () => {
    const a = await guardian('Finley');
    const b = await guardian('Gray');
    for (const g of [a, b]) {
      const member = await g.hub.members.add(g.householdId, { displayName: `${g === a ? 'A' : 'B'} kid`, color: '#336699' });
      g.calendars.setEvents('gcal:x', [
        { id: '1', title: `${g === a ? 'A' : 'B'} event`, start: { dateTime: '2026-12-08T16:00:00-06:00' }, end: { dateTime: '2026-12-08T17:00:00-06:00' } },
      ]);
      await g.hub.calendars.connect(g.householdId, { providerRef: 'gcal:x', name: 'x', memberIds: [member.id] });
      await g.hub.dashboards.create(g.householdId, { name: 'Hall', widgets: converted([member.id]) });
    }
    const [aDashboard] = await a.hub.dashboards.list(a.householdId);
    const { credential } = await a.hub.devices.create(a.householdId, { dashboardId: aDashboard.id, width: 758, height: 1024, orientation: 'portrait' });

    const device = hubOver(service()).hub;
    const { text } = await pollDashboardHtml(device, credential);
    expect(text).toContain('A event');
    expect(text).not.toContain('B event');
    expect((await poll(device, 'not-a-credential')).status).toBe(401);
  });
});
