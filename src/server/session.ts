import 'server-only';
import { redirect } from 'next/navigation';
import { hubFor } from './hub';
import { guardianClient } from './supabase';

/** The signed-in user, or a redirect to sign in. */
export async function requireUser() {
  const db = await guardianClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect('/login');
  return { db, user };
}

/**
 * The signed-in Guardian and their Household. Every Guardian page and action starts here;
 * the Hub it returns runs with the Guardian's own client, so row-level security applies.
 */
export async function requireGuardian() {
  const { db, user } = await requireUser();
  const { data: member } = await db.from('members').select('id, household_id').eq('user_id', user.id).maybeSingle();
  if (!member) redirect('/setup');
  return { db, user, memberId: member.id as string, householdId: member.household_id as string, hub: hubFor(db) };
}
