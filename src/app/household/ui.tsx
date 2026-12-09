import type { ReactNode } from 'react';

// Shared pieces for the Household pages: one look for every field, button and list.

export const input =
  'h-9 rounded-md border border-stone-300 bg-white px-2.5 text-[15px] text-stone-900 shadow-[0_1px_0_rgb(0_0_0/0.03)] transition-colors placeholder:text-stone-500 hover:border-stone-400 focus:border-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/15';
export const colorInput = 'h-9 w-11 cursor-pointer rounded-md border border-stone-300 bg-white p-1';
export const primary =
  'inline-flex h-9 items-center justify-center rounded-md bg-stone-900 px-3.5 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
export const secondary =
  'inline-flex h-8 items-center justify-center rounded-md border border-stone-300 bg-white px-3 text-sm font-medium text-stone-800 transition-colors hover:border-stone-400 hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/30 disabled:cursor-not-allowed disabled:opacity-60';
export const quiet =
  'inline-flex h-8 items-center rounded-md px-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-200/60 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/30 disabled:opacity-60';
export const danger =
  'inline-flex h-8 items-center rounded-md px-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700/30';

/** A tab's heading: what this part of the Household is, in one line. */
export function PanelHeader({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex max-w-prose flex-col gap-1">
        <h2 className="text-xl font-semibold tracking-tight text-stone-900">{title}</h2>
        {children && <p className="text-[15px] leading-relaxed text-stone-600">{children}</p>}
      </div>
      {action}
    </div>
  );
}

/** A white sheet holding a list of rows separated by hairlines. */
export function List({ children, empty }: { children: ReactNode[]; empty: ReactNode }) {
  if (children.length === 0) {
    return <p className="rounded-lg border border-dashed border-stone-300 px-4 py-6 text-center text-[15px] text-stone-600">{empty}</p>;
  }
  return (
    <ul className="divide-y divide-stone-200 overflow-hidden rounded-lg border border-stone-200 bg-white shadow-[0_1px_2px_rgb(28_25_23/0.04)]">
      {children}
    </ul>
  );
}

export function Row({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <li className={`flex flex-col gap-3 px-4 py-4 sm:px-5 ${muted ? 'bg-stone-50 text-stone-500' : ''}`}>{children}</li>;
}

/** A form for adding something, set apart from the list above it. */
export function AddPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg bg-stone-200/40 p-4 sm:p-5">
      <h3 className="text-[15px] font-semibold text-stone-900">{title}</h3>
      {children}
    </section>
  );
}

export function Field({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1.5 ${className}`}>
      <span className="text-[13px] font-medium text-stone-700">{label}</span>
      {children}
    </label>
  );
}

/** A checkbox the height of a field, so it lines up in a row of inputs. */
export function Checkbox({ name, label, defaultChecked }: { name: string; label: string; defaultChecked?: boolean }) {
  return (
    <label className="flex h-9 cursor-pointer select-none items-center gap-2 text-[15px] text-stone-800">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-4 cursor-pointer accent-stone-900" />
      {label}
    </label>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="max-w-prose text-sm leading-relaxed text-stone-600">{children}</p>;
}

export function Swatch({ color, size = 'md' }: { color: string; size?: 'sm' | 'md' }) {
  return (
    <span
      aria-hidden
      className={`inline-block shrink-0 rounded-full ring-1 ring-inset ring-black/10 ${size === 'sm' ? 'size-2.5' : 'size-3.5'}`}
      style={{ background: color }}
    />
  );
}

type Tone = 'ok' | 'warn' | 'bad' | 'neutral';
const tones: Record<Tone, string> = {
  ok: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  warn: 'bg-amber-50 text-amber-900 ring-amber-200',
  bad: 'bg-red-50 text-red-800 ring-red-200',
  neutral: 'bg-stone-100 text-stone-700 ring-stone-200',
};

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}>{children}</span>;
}

export function Notice({ tone, children }: { tone: 'warn' | 'bad'; children: ReactNode }) {
  return (
    <div role={tone === 'bad' ? 'alert' : undefined} className={`rounded-lg px-4 py-3 text-[15px] leading-relaxed ring-1 ring-inset ${tones[tone]}`}>
      {children}
    </div>
  );
}
