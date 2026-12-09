'use client';

import { useActionState } from 'react';
import { createKindle, replaceCredential, type CredentialState } from './actions';
import { Field, input, Notice, primary, quiet } from './ui';

function ShowOnce({ state }: { state: CredentialState }) {
  if (state.error) return <Notice tone="bad">{state.error}</Notice>;
  if (!state.credential) return null;
  return (
    <Notice tone="warn">
      <p className="font-medium">Copy this credential into the Kindle plugin now. It won&apos;t be shown again.</p>
      <code className="mt-2 block break-all rounded-md bg-white px-3 py-2 font-mono text-sm text-stone-900 ring-1 ring-inset ring-amber-200 selection:bg-amber-200">
        {state.credential}
      </code>
    </Notice>
  );
}

export function AddKindleForm({ dashboards }: { dashboards: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(createKindle, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-6">
        <Field label="Dashboard" className="col-span-2">
          <select name="dashboardId" required className={input}>
            {dashboards.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Width (px)">
          <input name="width" type="number" defaultValue={758} min={100} max={4000} className={`${input} tabular-nums`} />
        </Field>
        <Field label="Height (px)">
          <input name="height" type="number" defaultValue={1024} min={100} max={4000} className={`${input} tabular-nums`} />
        </Field>
        <Field label="Mounted">
          <select name="orientation" className={input}>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </Field>
        <Field label="Check every (s)">
          <input name="pollIntervalSeconds" type="number" defaultValue={300} min={60} max={86400} className={`${input} tabular-nums`} />
        </Field>
      </div>
      <p className="max-w-prose text-sm leading-relaxed text-stone-600">
        A Kindle running the TRMNL plugin reports its own screen size, so these only matter for other clients.
      </p>
      <button disabled={pending} className={`${primary} self-start`}>
        {pending ? 'Adding…' : 'Add Kindle'}
      </button>
      <ShowOnce state={state} />
    </form>
  );
}

export function ReplaceCredentialForm({ deviceId }: { deviceId: string }) {
  const [state, action, pending] = useActionState(replaceCredential, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="deviceId" value={deviceId} />
      <button disabled={pending} className={`${quiet} self-start`}>
        {pending ? 'Replacing…' : 'Replace credential'}
      </button>
      <ShowOnce state={state} />
    </form>
  );
}
