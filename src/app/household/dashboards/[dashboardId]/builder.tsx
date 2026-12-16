'use client';

import { useEffect, useRef, useState, useTransition, type DragEvent } from 'react';
import { WEATHER_STYLES } from '@/core/weather';
import { MAX_NOTE_LENGTH } from '@/core/widgets/limits';
import type { PaletteEntry, Widget } from '@/core/widgets/widget';
import { saveDashboardWidgets } from '../../actions';
import { Notice, primary, quiet } from '../../ui';

/** The Kindles the preview draws for: a Paperwhite held upright, and on its side. */
const SHAPES = [
  { id: 'portrait', label: 'Kindle portrait', width: 758, height: 1024 },
  { id: 'landscape', label: 'Kindle landscape', width: 1024, height: 758 },
] as const;
const PREVIEW_SCALE = 0.4;

/** Kinds planned for later, shown in the palette so Guardians know they're coming. */
const LATER = ['Chores', 'Meals'];

const WEATHER_STYLE_LABELS: Record<(typeof WEATHER_STYLES)[number], string> = { forecast: 'Forecast', 'right-now': 'Right now' };

let added = 0;
/** An id for a Widget added in this browser; ids only need to be unique within the Dashboard. */
const newId = () => `new-${Date.now().toString(36)}-${added++}`;

function labelOf(w: Widget, palette: PaletteEntry[]) {
  const entry = palette.find((p) => p.kind === w.kind && (w.kind !== 'member-day' || p.settings.memberId === w.settings.memberId));
  if (entry) return entry.label;
  return w.kind === 'member-day' ? "A removed Member's day" : w.kind;
}

/** One setting's options as a row of buttons, the chosen one pressed. */
function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <fieldset className="flex flex-wrap items-center gap-2">
      <legend className="sr-only">{label}</legend>
      <span aria-hidden className="w-24">{label}</span>
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          className={`rounded px-2 py-0.5 text-xs ${value === o.id ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white hover:border-stone-500'}`}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

const WIDTHS = [
  { id: 'full', label: 'Full' },
  { id: 'half', label: 'Half' },
] as const;

/** A Note's settings as the builder edits them: text so far, and its show-until day or ''. */
const noteOf = (w: Widget) => ({
  text: typeof w.settings.text === 'string' ? w.settings.text : '',
  showUntil: typeof w.settings.showUntil === 'string' ? w.settings.showUntil : '',
});

const weatherStyleOf = (w: Widget) => WEATHER_STYLES.find((style) => style === w.settings.weatherStyle) ?? 'forecast';

/** The row's key setting, so it reads at a glance without opening it. */
function keySettingOf(w: Widget) {
  if (w.kind === 'weather') return WEATHER_STYLE_LABELS[weatherStyleOf(w)];
  if (w.kind === 'note') {
    const { showUntil } = noteOf(w);
    const text = noteOf(w).text.trim();
    const until = showUntil ? ` · until ${showUntil}` : '';
    return (text ? `“${text.length > 24 ? `${text.slice(0, 23)}…` : text}”` : 'No text yet') + until;
  }
  return null;
}

/** Each Kindle's picture of the unsaved Widgets, redrawn shortly after they stop changing. */
function usePreviews(dashboardId: string, widgets: Widget[]) {
  const [images, setImages] = useState<Record<string, string>>({});
  const [state, setState] = useState<'drawing' | 'ready' | 'error'>('drawing');
  // A Note still being written has no text yet: preview the rest rather than fail.
  const body = JSON.stringify(widgets.filter((w) => w.kind !== 'note' || noteOf(w).text.trim()));
  // The pictures on show, released when newer ones replace them or the builder closes.
  const shown = useRef<string[]>([]);
  useEffect(() => () => shown.current.forEach((u) => URL.revokeObjectURL(u)), []);
  useEffect(() => {
    const controller = new AbortController();
    const created: string[] = [];
    const timer = setTimeout(async () => {
      setState('drawing');
      try {
        const drawn = await Promise.all(
          SHAPES.map(async (s) => {
            const res = await fetch(`/household/dashboards/${dashboardId}/preview`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ widgets: JSON.parse(body), width: s.width, height: s.height }),
              signal: controller.signal,
            });
            if (!res.ok) throw new Error(`preview ${res.status}`);
            const url = URL.createObjectURL(await res.blob());
            created.push(url);
            return [s.id, url] as const;
          }),
        );
        if (controller.signal.aborted) throw new Error('replaced');
        shown.current.forEach((u) => URL.revokeObjectURL(u));
        shown.current = [...created];
        setImages(Object.fromEntries(drawn));
        setState('ready');
      } catch {
        // A newer edit replaced this run, or it failed: its pictures will never be shown.
        created.forEach((u) => URL.revokeObjectURL(u));
        if (!controller.signal.aborted) setState('error');
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [dashboardId, body]);
  return { images, state };
}

export function Builder({
  dashboardId,
  name,
  saved,
  palette,
  hasWeatherPlace,
}: {
  dashboardId: string;
  name: string;
  saved: Widget[];
  palette: PaletteEntry[];
  /** Without a weather place, Weather stays off the Kindle; its row says where to set one. */
  hasWeatherPlace: boolean;
}) {
  const [widgets, setWidgets] = useState(saved);
  /** The saved list, to tell whether the working copy has changed since. */
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(saved));
  const [open, setOpen] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const dirty = JSON.stringify(widgets) !== savedJson;
  const { images, state } = usePreviews(dashboardId, widgets);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const add = (entry: PaletteEntry, before: string | null = null) => {
    const w: Widget = { id: newId(), kind: entry.kind, settings: entry.settings, width: 'full' };
    setWidgets((ws) => {
      const at = before ? ws.findIndex((x) => x.id === before) : -1;
      const i = at < 0 ? ws.length : at;
      return [...ws.slice(0, i), w, ...ws.slice(i)];
    });
    // A Note starts empty, so it opens to be written.
    if (w.kind === 'note') setOpen(w.id);
  };
  const moveBefore = (id: string, before: string | null) =>
    setWidgets((ws) => {
      // Dropped back on itself: nothing moves.
      if (before === id) return ws;
      const moving = ws.find((x) => x.id === id);
      if (!moving) return ws;
      const rest = ws.filter((x) => x.id !== id);
      const at = before ? rest.findIndex((x) => x.id === before) : -1;
      const i = at < 0 ? rest.length : at;
      return [...rest.slice(0, i), moving, ...rest.slice(i)];
    });
  const moveBy = (id: string, step: -1 | 1) =>
    setWidgets((ws) => {
      const i = ws.findIndex((x) => x.id === id);
      const j = i + step;
      if (j < 0 || j >= ws.length) return ws;
      const next = [...ws];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const update = (id: string, settings: Record<string, unknown>) =>
    setWidgets((ws) => ws.map((x) => (x.id === id ? { ...x, settings: { ...x.settings, ...settings } } : x)));
  const setWidth = (id: string, width: Widget['width']) => setWidgets((ws) => ws.map((x) => (x.id === id ? { ...x, width } : x)));
  const remove = (id: string) => setWidgets((ws) => ws.filter((x) => x.id !== id));

  /** A drop on a row (or the end zone): a palette entry is added there, a dragged row moves there. */
  const drop = (e: DragEvent, before: string | null) => {
    e.preventDefault();
    const entry = e.dataTransfer.getData('application/x-family-hub-widget');
    if (dragging) moveBefore(dragging, before);
    else if (entry) add(JSON.parse(entry) as PaletteEntry, before);
    setDragging(null);
  };

  const save = () =>
    startSaving(async () => {
      setError(null);
      const result = await saveDashboardWidgets(dashboardId, widgets);
      if ('error' in result) setError(result.error);
      else setSavedJson(JSON.stringify(widgets));
    });

  return (
    <>
      <header className="border-b border-stone-200 bg-white/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-5 py-6 sm:px-8">
          {/* A plain link, so leaving with unsaved changes gets the browser's warning. */}
          <a href="/household?tab=dashboards" className="self-start text-sm text-stone-600 underline-offset-2 hover:text-stone-900 hover:underline">
            ← Dashboards
          </a>
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900 text-balance">{name}</h1>
          <p className="max-w-prose text-[15px] text-stone-600">Order Widgets top to bottom. Each Kindle lays the same order out for its own shape.</p>
        </div>
      </header>

      <div className={`sticky top-0 z-10 border-b ${dirty ? 'border-amber-200 bg-amber-50' : 'border-stone-200 bg-stone-50/90'} backdrop-blur`}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-2.5 sm:px-8">
          <span role="status" className={`text-sm ${dirty ? 'font-medium text-amber-900' : 'text-stone-600'}`}>
            {dirty ? 'Unsaved changes: Kindles still show the saved version' : 'Saved. Kindles show this.'}
          </span>
          <button onClick={save} disabled={!dirty || saving} className={primary} aria-busy={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-8 sm:px-8 lg:flex-row lg:items-start">
        <aside className="flex shrink-0 flex-col gap-1.5 lg:w-52">
          <h2 className="text-[13px] font-semibold text-stone-700">Add a Widget</h2>
          <p className="text-xs text-stone-500">Click to add at the end, or drag into place.</p>
          {palette.map((entry) => (
            <button
              key={`${entry.kind}:${String(entry.settings.memberId ?? '')}`}
              draggable
              onDragStart={(e) => {
                setDragging(null);
                e.dataTransfer.setData('application/x-family-hub-widget', JSON.stringify(entry));
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => add(entry)}
              className="flex cursor-grab items-center justify-between gap-2 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-left text-sm text-stone-800 transition-colors hover:border-stone-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/30"
            >
              <span className="truncate">{entry.label}</span>
              <span aria-hidden className="text-stone-400">+</span>
            </button>
          ))}
          {LATER.map((label) => (
            <button key={label} disabled className="flex cursor-not-allowed items-center justify-between rounded-md border border-stone-200 bg-white px-2.5 py-1.5 text-left text-sm text-stone-500">
              {label}
              <span className="text-[10px] uppercase tracking-wide">later</span>
            </button>
          ))}
        </aside>

        <section className="flex min-w-0 flex-col gap-1.5 lg:w-80 lg:shrink-0">
          <h2 className="text-[13px] font-semibold text-stone-700">Widgets on this Dashboard, in order</h2>
          {error && <Notice tone="bad">{error}</Notice>}
          {widgets.length === 0 && (
            <p className="rounded-md border border-dashed border-stone-300 px-3 py-4 text-center text-sm text-stone-600">
              No Widgets yet. Kindles showing this Dashboard will be blank until you add one.
            </p>
          )}
          <ol className="flex flex-col gap-1.5">
            {widgets.map((w, i) => {
              const isOpen = open === w.id;
              const keySetting = keySettingOf(w);
              const needsPlace = w.kind === 'weather' && !hasWeatherPlace;
              return (
                <li
                  key={w.id}
                  draggable
                  onDragStart={(e) => {
                    setDragging(w.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => setDragging(null)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => drop(e, w.id)}
                  className={`flex flex-col rounded-md border bg-white text-sm ${dragging === w.id ? 'border-stone-900 opacity-50' : isOpen ? 'border-stone-900' : 'border-stone-300'}`}
                >
                  <div className="flex items-center gap-2 px-2 py-1.5">
                    <span aria-hidden className="cursor-grab select-none text-stone-400">⠿</span>
                    <button
                      onClick={() => setOpen(isOpen ? null : w.id)}
                      aria-expanded={isOpen}
                      className="flex min-w-0 flex-1 items-center gap-1 text-left text-stone-900"
                    >
                      <span className="max-w-[60%] shrink-0 truncate">{labelOf(w, palette)}</span>
                      {keySetting && <span className="min-w-0 truncate text-xs text-stone-500">· {keySetting}</span>}
                      {needsPlace && <span className="shrink-0 text-xs text-amber-800">· No place set</span>}
                      {w.width === 'half' && (
                        <span className="shrink-0 text-xs text-stone-500" title="Half width">
                          · ½
                        </span>
                      )}
                      <span aria-hidden className="ml-auto text-stone-400">{isOpen ? '▴' : '▾'}</span>
                    </button>
                    <button onClick={() => remove(w.id)} className="px-1 text-stone-400 hover:text-red-700" aria-label={`Remove ${labelOf(w, palette)}`}>
                      ✕
                    </button>
                  </div>
                  {isOpen && (
                    <div className="flex flex-col gap-2.5 border-t border-stone-200 px-2.5 py-2.5 text-[13px] text-stone-700">
                      {needsPlace && (
                        <p className="rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
                          Kindles leave the weather out until the Household has a place. Set &ldquo;Weather for&rdquo; in{' '}
                          <a href="/household" className="font-medium underline underline-offset-2">
                            Settings
                          </a>{' '}
                          on the Household tab.
                        </p>
                      )}
                      {w.kind === 'note' && (
                        <div className="flex flex-col gap-2">
                          <label className="flex flex-col gap-1">
                            <span>Text</span>
                            {/* One line of input: a Kindle draws a Note as running text, so line breaks would be lost. */}
                            <input
                              type="text"
                              value={noteOf(w).text}
                              onChange={(e) => update(w.id, { text: e.target.value })}
                              maxLength={MAX_NOTE_LENGTH}
                              className="rounded border border-stone-300 bg-white px-2 py-1 text-sm text-stone-900"
                            />
                            <span className="text-xs text-stone-500">
                              {noteOf(w).text.length} / {MAX_NOTE_LENGTH}
                            </span>
                          </label>
                          <label className="flex flex-wrap items-center gap-2">
                            <span className="w-24">Show until</span>
                            <input
                              type="date"
                              value={noteOf(w).showUntil}
                              onChange={(e) => update(w.id, { showUntil: e.target.value || null })}
                              className="rounded border border-stone-300 bg-white px-2 py-0.5 text-sm text-stone-900"
                            />
                            <span className="text-xs text-stone-500">Leave empty to keep showing it. It stays here to use again.</span>
                          </label>
                        </div>
                      )}
                      {w.kind === 'weather' && (
                        <Choice
                          label="Weather Style"
                          options={WEATHER_STYLES.map((id) => ({ id, label: WEATHER_STYLE_LABELS[id] }))}
                          value={weatherStyleOf(w)}
                          onChange={(weatherStyle) => update(w.id, { weatherStyle })}
                        />
                      )}
                      <Choice label="Width" options={WIDTHS} value={w.width} onChange={(width) => setWidth(w.id, width)} />
                      <p className="text-xs text-stone-500">Two half-width Widgets in a row sit side by side on a portrait Kindle.</p>
                      <div className="flex items-center gap-1">
                        <button onClick={() => moveBy(w.id, -1)} disabled={i === 0} className={`${quiet} h-7 text-xs`}>
                          Move up
                        </button>
                        <button onClick={() => moveBy(w.id, 1)} disabled={i === widgets.length - 1} className={`${quiet} h-7 text-xs`}>
                          Move down
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => drop(e, null)}
            className="rounded-md border border-dashed border-stone-300 py-2 text-center text-xs text-stone-500"
          >
            Drop here to add at the end
          </div>
        </section>

        <section className="flex min-w-0 flex-1 flex-col gap-3" aria-label="Preview">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-stone-700">
            How Kindles will show it
            {state === 'drawing' && <span className="font-normal text-stone-500">Drawing…</span>}
          </h2>
          {state === 'error' && <Notice tone="bad">The preview could not be drawn.</Notice>}
          <div className="flex flex-wrap items-start gap-5">
            {SHAPES.map((s) => (
              // Each Kindle shrinks with the space it gets, keeping its own shape.
              <figure key={s.id} className="flex w-full min-w-0 flex-col gap-1.5" style={{ maxWidth: s.width * PREVIEW_SCALE + 24 }}>
                <div className="rounded-[14px] bg-stone-800 p-3 shadow-lg">
                  <div className="w-full bg-white" style={{ aspectRatio: `${s.width} / ${s.height}` }}>
                    {images[s.id] && (
                      // A server-drawn PNG from a blob: URL; next/image adds nothing here.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={images[s.id]} alt={`${name} on a ${s.label}`} width={s.width} height={s.height} className={`h-auto w-full ${state === 'drawing' ? 'opacity-60' : ''}`} />
                    )}
                  </div>
                </div>
                <figcaption className="text-xs text-stone-600">{s.label}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
