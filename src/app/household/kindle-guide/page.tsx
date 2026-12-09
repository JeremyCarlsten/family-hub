import Link from 'next/link';

export default function KindleGuidePage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-6 py-10 leading-relaxed">
      <Link href="/household#devices" className="text-sm underline">Back to Devices</Link>
      <h1 className="text-3xl font-semibold">Preparing a Kindle</h1>
      <p className="rounded bg-amber-50 p-3">
        Kindles are an experimental Device. These steps are for the first-generation Kindle Paperwhite and will be
        confirmed by hardware testing; follow them at your own risk.
      </p>
      <ol className="flex list-decimal flex-col gap-3 pl-6">
        <li>
          <strong>Jailbreak.</strong> On firmware 5.6.1.1 the community route is: downgrade to 5.3.3 or 5.4.4, run the K5
          jailbreak, update back, then install the hotfix and current developer certificates. See kindlemodding.org.
        </li>
        <li>
          <strong>Block firmware updates</strong> so an update doesn&apos;t undo the jailbreak.
        </li>
        <li>
          <strong>Install KOReader</strong> (the <code>kindle</code> package for this model) and the Family Hub build of
          the trmnl-koreader plugin.
        </li>
        <li>
          <strong>Add the Kindle</strong> on the Devices page and copy its credential. It is shown once.
        </li>
        <li>
          <strong>Configure the plugin</strong> with this site&apos;s address as the server and the credential as the
          access token.
        </li>
        <li>
          <strong>Keep it awake:</strong> plug it into USB power, turn on KOReader&apos;s Keep alive, and turn off
          auto-suspend.
        </li>
        <li>
          Check the Devices page: its last check-in should update within a few minutes.
        </li>
      </ol>
    </main>
  );
}
