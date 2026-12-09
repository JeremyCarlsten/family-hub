import Link from 'next/link';

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-5 px-8 py-16">
      <p className="text-sm font-semibold uppercase tracking-widest text-stone-500">Family Hub</p>
      <h1 className="text-5xl font-semibold tracking-tight sm:text-6xl">One household, many displays.</h1>
      <p className="max-w-xl text-xl leading-relaxed text-stone-600">A family command center for calendars, chores and daily routines, built around the devices a household already owns.</p>
      <Link href="/household" className="self-start rounded bg-stone-900 px-5 py-3 text-white">Sign in</Link>
    </main>
  );
}
