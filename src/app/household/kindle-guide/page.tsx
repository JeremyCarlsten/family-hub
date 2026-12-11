import { headers } from 'next/headers';
import Link from 'next/link';
import type { ReactNode } from 'react';

const PLUGIN_REPO = 'https://github.com/usetrmnl/trmnl-koreader';

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xl font-semibold">
        {n}. {title}
      </h2>
      {children}
    </section>
  );
}

function Path({ children }: { children: ReactNode }) {
  return <strong className="whitespace-nowrap">{children}</strong>;
}

export default async function KindleGuidePage() {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https');
  const baseUrl = `${proto}://${host}`;
  const local = /^(localhost|127\.)/.test(host);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-10 leading-relaxed">
      <Link href="/household#devices" className="text-sm underline">
        Back to Devices
      </Link>
      <h1 className="text-3xl font-semibold">Preparing a Kindle</h1>
      <p className="rounded bg-amber-50 p-3">
        Kindles are an experimental Device, written for the first-generation Kindle Paperwhite (EY21, firmware 5.6.1.1).
        Jailbreaking can leave a Kindle unusable; follow these steps at your own risk.
      </p>

      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">Before you start</h2>
        <ul className="flex list-disc flex-col gap-1 pl-6">
          <li>The Kindle, a USB cable, and a computer.</li>
          <li>The Kindle on the same Wi-Fi network as Family Hub, if you run Family Hub on your own computer.</li>
          <li>A Dashboard for the Kindle to show, set up on the Household page.</li>
        </ul>
      </section>

      <Step n={1} title="Jailbreak the Kindle">
        <p>
          Follow the Paperwhite 1 instructions at <a className="underline" href="https://kindlemodding.org">kindlemodding.org</a>. On
          5.6.1.1 the usual route is to downgrade to 5.3.3 or 5.4.4, run the K5 jailbreak, update back to 5.6.1.1, then install the
          jailbreak hotfix and the current developer certificates. Without the certificates, KUAL reports that extensions are
          &ldquo;not signed by an authorised developer&rdquo;.
        </p>
      </Step>

      <Step n={2} title="Block firmware updates">
        <p>
          Apply the update-blocking step from the same site, so an over-the-air update can&apos;t undo the jailbreak. Amazon no
          longer supports this model, but the Kindle still checks for updates.
        </p>
      </Step>

      <Step n={3} title="Install KOReader">
        <p>
          Install KOReader from <a className="underline" href="https://github.com/koreader/koreader/releases">its releases page</a>{' '}
          using the <code>kindle</code> package, which is the one for the Paperwhite 1. If it doesn&apos;t start, try{' '}
          <code>kindlepw2</code>, which some owners report working. Start KOReader from KUAL.
        </p>
      </Step>

      <Step n={4} title="Add the Kindle in Family Hub">
        <p>
          On the <Link className="underline" href="/household#devices">Devices</Link> section, add a Kindle (758 × 1024, portrait) and
          choose its Dashboard. Copy the credential it shows: it is shown <strong>once</strong>. If you lose it, use Replace
          credential.
        </p>
      </Step>

      <Step n={5} title="Install the TRMNL plugin">
        <ol className="flex list-decimal flex-col gap-1 pl-6">
          <li>
            Download <a className="underline" href={PLUGIN_REPO}>trmnl-koreader</a> (green Code button, then Download ZIP) and unzip
            it.
          </li>
          <li>
            Open <code>trmnl.koplugin/apikey.txt</code> and replace its contents with the Kindle&apos;s credential.
          </li>
          <li>
            Connect the Kindle over USB and copy the whole <code>trmnl.koplugin</code> folder into <code>koreader/plugins/</code> on
            the Kindle&apos;s drive. Eject it and restart KOReader.
          </li>
        </ol>
      </Step>

      <Step n={6} title="Point the plugin at Family Hub">
        <p>
          In KOReader, open <Path>Tools → TRMNL Display → Configure TRMNL</Path> and set:
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded bg-stone-100 p-3">
          <dt className="font-medium">API Key</dt>
          <dd>The Kindle&apos;s credential, if it isn&apos;t already filled in from apikey.txt</dd>
          <dt className="font-medium">Base URL</dt>
          <dd>
            <code>{local ? 'http://<your computer’s address>:3000' : baseUrl}</code>, with no trailing slash and no{' '}
            <code>/api/display</code>
          </dd>
          <dt className="font-medium">MAC address settings</dt>
          <dd>Leave as they are; Family Hub doesn&apos;t use them</dd>
        </dl>
        {local && (
          <p className="rounded bg-sky-50 p-3">
            You&apos;re viewing this page on <code>{host}</code>, which the Kindle can&apos;t reach. Use your computer&apos;s address on
            your home network instead (on Windows, <code>ipconfig</code> lists it as IPv4 Address, for example{' '}
            <code>http://192.168.1.20:3000</code>). The first time the Kindle connects, Windows may ask whether to let Node.js accept
            connections: allow it on private networks.
          </p>
        )}
        <p>
          Then choose <Path>Tools → TRMNL Display → Fetch screen now</Path>. Today&apos;s Dashboard should appear. Tap to dismiss it.
        </p>
      </Step>

      <Step n={7} title="Run it on the wall">
        <ul className="flex list-disc flex-col gap-1 pl-6">
          <li>Keep the Kindle on USB power.</li>
          <li>
            Stop the Kindle sleeping. KOReader can put it to sleep two separate ways, and either one stops the Dashboard updating:
            <ul className="mt-1 flex list-[circle] flex-col gap-1 pl-6">
              <li>
                <Path>Settings → Device → Auto suspend timeout</Path>: off. KOReader&apos;s own timer, 15 minutes unless you change it.
              </li>
              <li>
                <Path>Tools → More tools → Keep alive</Path>, then press <strong>Stay alive</strong>. Pressing Close instead lets the
                Kindle sleep again. This lasts until the Kindle restarts, so do it again after every restart.
              </li>
            </ul>
          </li>
          <li>
            Stop KOReader asking about Wi-Fi. By default it asks before turning Wi-Fi on for each check-in, and again before turning it
            off, and nobody is there to answer:
            <ul className="mt-1 flex list-[circle] flex-col gap-1 pl-6">
              <li>
                <Path>Settings → Network → Action when Wi-Fi is off</Path>: <strong>Turn on</strong>.
              </li>
              <li>
                <Path>Settings → Network → Action when done with Wi-Fi</Path>: <strong>Leave on</strong> while the Kindle is on USB
                power, so each check-in doesn&apos;t wait to reconnect. Choose <strong>Turn off</strong> instead if it runs on battery.
              </li>
            </ul>
          </li>
          <li>
            <Path>Settings → Frontlight</Path>: zero. Or, to read it in the dark, set the brightness you like and turn on{' '}
            <Path>Settings → Screen → Automatic dimmer</Path>: the light dims after the idle time you choose, and a tap brings it back.
            That first tap only wakes the light; tap again to fetch a new screen. Check-ins don&apos;t count as activity, so the light
            stays dim between them.
          </li>
          <li>
            Keep the screen clean of ghosting:
            <ul className="mt-1 flex list-[circle] flex-col gap-1 pl-6">
              <li>
                <Path>Tools → TRMNL Display → E-ink refresh type</Path>: <strong>Full</strong>. The default, UI, leaves faint traces of
                earlier screens that build up over the day. Full clears the screen each time, at the cost of a brief black flash.
              </li>
              <li>
                <Path>Tools → TRMNL Display → Hide status notifications</Path>, so the &ldquo;Screen updated&rdquo; messages don&apos;t
                leave their own marks. Errors still show.
              </li>
            </ul>
            The plugin redraws at every check-in, even when nothing changed, so with Full the screen flashes once per poll interval
            (never during quiet hours). If the flash bothers you, try Flash UI, or raise the Kindle&apos;s interval on the Devices page.
          </li>
          <li>
            <Path>Tools → TRMNL Display → Dashboard gestures</Path>: &ldquo;Hold closes, tap fetches a new screen&rdquo;, so a passing
            tap refreshes instead of closing it.
          </li>
          <li>
            <Path>Tools → TRMNL Display → Start dashboard</Path>, and leave KOReader on that screen.
          </li>
        </ul>
        <p>
          The Kindle checks in at the poll interval set for it on the Devices page (5 minutes by default) and only downloads a new
          image when the Dashboard has changed.
        </p>
      </Step>

      <Step n={8} title="Check it">
        <p>
          On the Devices page, the Kindle&apos;s last check-in should update within one poll interval.
        </p>
      </Step>

      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">If something goes wrong</h2>
        <ul className="flex list-disc flex-col gap-2 pl-6">
          <li>
            <strong>&ldquo;Failed to reach TRMNL API&rdquo;:</strong> the request never arrived. Check the Base URL, that the Kindle is
            on the same Wi-Fi, and that your computer&apos;s firewall allows port 3000.
          </li>
          <li>
            <strong>An error saying &ldquo;unauthorized&rdquo;:</strong> the credential is wrong, was replaced, or the Kindle was
            revoked. Use Replace credential on the Devices page and enter the new one.
          </li>
          <li>
            <strong>The screen doesn&apos;t change:</strong> the Dashboard only changes when its Events or the time do. Use Sync now on
            a Calendar, then tap the screen to fetch.
          </li>
          <li>
            <strong>&ldquo;Sleeping&rdquo; on the screen:</strong> the Kindle went to sleep and stopped checking in. Press the power
            button to wake it; the plugin fetches a new screen when it wakes. Then check both sleep settings in step 7, and remember
            Keep alive needs Stay alive again after every restart.
          </li>
          <li>
            <strong>The Kindle keeps asking to turn Wi-Fi on or off:</strong> set the two Network actions in step 7, so it turns Wi-Fi
            on by itself and doesn&apos;t ask when it&apos;s done.
          </li>
          <li>
            <strong>Anything else:</strong> the plugin writes errors to <code>koreader/crash.log</code> on the Kindle&apos;s drive.
          </li>
        </ul>
      </section>

      <p className="rounded bg-stone-100 p-3 text-sm">
        Over plain HTTP on your home network, the credential travels unencrypted, so only use this on a network you trust. The
        plugin also skips certificate checks on HTTPS; a Family Hub build of the plugin that checks certificates is planned before
        Kindles connect to a hosted Family Hub.
      </p>
    </main>
  );
}
