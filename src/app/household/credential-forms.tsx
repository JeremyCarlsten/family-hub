'use client';

import { useActionState } from 'react';
import { createKindle, replaceCredential, type CredentialState } from './actions';

function ShowOnce({ state }: { state: CredentialState }) {
  if (state.error) return <p className="rounded bg-red-50 p-3 text-red-800">{state.error}</p>;
  if (!state.credential) return null;
  return (
    <div className="rounded border border-amber-400 bg-amber-50 p-3">
      <p className="font-medium">Device credential: copy it into the Kindle plugin now. It won&apos;t be shown again.</p>
      <code className="mt-2 block break-all rounded bg-white p-2 text-sm">{state.credential}</code>
    </div>
  );
}

export function AddKindleForm({ dashboards }: { dashboards: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(createKindle, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-sm">Dashboard</span>
          <select name="dashboardId" required className="rounded border border-stone-300 px-2 py-1">
            {dashboards.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Width</span>
          <input name="width" type="number" defaultValue={758} min={100} max={4000} className="rounded border border-stone-300 px-2 py-1" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Height</span>
          <input name="height" type="number" defaultValue={1024} min={100} max={4000} className="rounded border border-stone-300 px-2 py-1" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Mounted</span>
          <select name="orientation" className="rounded border border-stone-300 px-2 py-1">
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm">Poll every (seconds)</span>
          <input name="pollIntervalSeconds" type="number" defaultValue={300} min={60} max={86400} className="rounded border border-stone-300 px-2 py-1" />
        </label>
      </div>
      <button disabled={pending || dashboards.length === 0} className="self-start rounded bg-stone-900 px-4 py-2 text-white disabled:opacity-50">
        Add Kindle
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
      <button disabled={pending} className="self-start text-sm underline">Replace credential</button>
      <ShowOnce state={state} />
    </form>
  );
}
