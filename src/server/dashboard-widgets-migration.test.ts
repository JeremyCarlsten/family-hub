/**
 * The conversion existing Dashboards went through when they became Widget lists, against a real local
 * Supabase. Run `supabase start`, then `pnpm test:db`.
 */
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

const url = process.env.SUPABASE_TEST_URL;
const serviceKey = process.env.SUPABASE_TEST_SERVICE_KEY ?? '';
const anonKey = process.env.SUPABASE_TEST_ANON_KEY ?? '';

const service = () => createClient(url!, serviceKey, { auth: { persistSession: false } });

async function householdWith(...names: string[]) {
  const db = service();
  const { data: household, error } = await db.from('households').insert({ name: 'Converted', time_zone: 'America/Chicago' }).select().single();
  if (error) throw error;
  const members: string[] = [];
  for (const name of names) {
    const { data, error } = await db.from('members').insert({ household_id: household.id, display_name: name, color: '#336699' }).select().single();
    if (error) throw error;
    members.push(data.id);
  }
  return { householdId: household.id as string, members };
}

async function convert(householdId: string, memberIds: string[], weatherStyle: string) {
  const { data, error } = await service().rpc('dashboard_widgets_from_choices', { hid: householdId, member_ids: memberIds, weather_style: weatherStyle });
  if (error) throw error;
  return (data as { id: string; kind: string; settings: unknown; width: string }[]).map(({ id, ...rest }) => {
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    return rest;
  });
}

const full = (kind: string, settings: object = {}) => ({ kind, settings, width: 'full' });

describe.skipIf(!url)('Converting Dashboards to Widgets (local Supabase)', () => {
  it("converts to Date, Weather in its Weather Style, each chosen Member's day in order, then Everyone's day", async () => {
    const { householdId, members: [sam, robin] } = await householdWith('Sam', 'Robin');
    expect(await convert(householdId, [robin, sam], 'right-now')).toEqual([
      full('date'),
      full('weather', { weatherStyle: 'right-now' }),
      full('member-day', { memberId: robin }),
      full('member-day', { memberId: sam }),
      full('everyone-day'),
    ]);
  });

  it('leaves out the weather when its Weather Style was off', async () => {
    const { householdId, members: [sam] } = await householdWith('Sam');
    expect(await convert(householdId, [sam], 'off')).toEqual([full('date'), full('member-day', { memberId: sam }), full('everyone-day')]);
  });

  it('drops chosen Members who are no longer in the Household', async () => {
    const { householdId } = await householdWith();
    const other = await householdWith('Elsewhere');
    expect(await convert(householdId, [randomUUID(), other.members[0]], 'forecast')).toEqual([
      full('date'),
      full('weather', { weatherStyle: 'forecast' }),
      full('everyone-day'),
    ]);
  });

  it('is not available to Guardians or anyone signed out', async () => {
    const { householdId } = await householdWith();
    const anon = createClient(url!, anonKey, { auth: { persistSession: false } });
    const { error } = await anon.rpc('dashboard_widgets_from_choices', { hid: householdId, member_ids: [], weather_style: 'off' });
    expect(error).not.toBeNull();
  });

  it('removed the old Members and Weather Style columns', async () => {
    const { error } = await service().from('dashboards').select('member_ids').limit(1);
    expect(error).not.toBeNull();
    expect((await service().from('dashboards').select('weather_style').limit(1)).error).not.toBeNull();
  });
});
