import { redirect } from 'next/navigation';
import { requireUser } from '@/server/session';

async function createHousehold(formData: FormData) {
  'use server';
  const { db } = await requireUser();
  const { error } = await db.rpc('create_household', {
    household_name: String(formData.get('household') ?? '').trim(),
    tz: String(formData.get('timeZone') ?? ''),
    guardian_name: String(formData.get('name') ?? '').trim(),
  });
  if (error) redirect('/setup?error=1');
  redirect('/household');
}

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { db, user } = await requireUser();
  const { data: member } = await db.from('members').select('id').eq('user_id', user.id).maybeSingle();
  if (member) redirect('/household');
  const { error } = await searchParams;
  const zones = Intl.supportedValuesOf('timeZone');
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-6">
      <h1 className="text-3xl font-semibold">Set up your Household</h1>
      {error && <p className="rounded bg-red-50 p-3 text-red-800">That didn&apos;t work. Check the fields and try again.</p>}
      <form action={createHousehold} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">Household name</span>
          <input name="household" required maxLength={100} className="rounded border border-stone-300 px-3 py-2" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">Your name, as shown on Dashboards</span>
          <input name="name" required maxLength={60} className="rounded border border-stone-300 px-3 py-2" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">Time zone</span>
          <select name="timeZone" required defaultValue="" className="rounded border border-stone-300 px-3 py-2">
            <option value="" disabled>
              Choose your time zone
            </option>
            {zones.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </label>
        <button className="rounded bg-stone-900 px-4 py-3 text-white">Create Household</button>
      </form>
    </main>
  );
}
