import { signInWithEmail, signInWithGoogle } from './actions';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-6">
      <h1 className="text-3xl font-semibold">Sign in to Family Hub</h1>
      <p className="text-stone-600">Family Hub is invite-only for now.</p>
      {error && <p className="rounded bg-red-50 p-3 text-red-800">Sign-in didn&apos;t work. Try again.</p>}
      {sent && <p className="rounded bg-green-50 p-3 text-green-800">If that address is invited, a sign-in link is on its way.</p>}
      <form action={signInWithGoogle}>
        <button className="w-full rounded bg-stone-900 px-4 py-3 text-white">Continue with Google</button>
      </form>
      <form action={signInWithEmail} className="flex flex-col gap-2">
        <label htmlFor="email" className="text-sm font-medium">Or get a sign-in link by email</label>
        <input id="email" name="email" type="email" required className="rounded border border-stone-300 px-3 py-2" />
        <button className="rounded border border-stone-900 px-4 py-2">Email me a link</button>
      </form>
    </main>
  );
}
