import { randomUUID } from 'node:crypto';
import { date } from './date';
import { everyoneDay, memberDay } from './day';
import { note } from './note';
import { weather } from './weather';
import type { Member } from '../store';
import { InvalidWidgetError, type PaletteEntry, type Widget, type WidgetInput, type WidgetKind } from './widget';

/**
 * Every kind of Widget, by the name stored on a Widget (ADR 0002). A new kind is one definition and
 * one entry here.
 */
export const REGISTRY = {
  date,
  weather,
  'member-day': memberDay,
  'everyone-day': everyoneDay,
  note,
};

export type WidgetKindName = keyof typeof REGISTRY;

// Stored Widgets are typed loosely; the registry checks a kind's settings before they reach it.
type AnyKind = WidgetKind<Record<string, unknown>, unknown>;

/** The kind a stored Widget names, or null when the name is unknown. */
export function kindOf(name: string): AnyKind | null {
  return Object.hasOwn(REGISTRY, name) ? (REGISTRY[name as WidgetKindName] as unknown as AnyKind) : null;
}

/** Check Widgets a Guardian is saving: every kind known, every kind's settings accepted. */
export function checkWidgets(input: unknown): Widget[] {
  if (!Array.isArray(input)) throw new InvalidWidgetError('Widgets must be a list');
  return input.map((raw: Partial<WidgetInput> | null) => {
    if (typeof raw !== 'object' || raw === null) throw new InvalidWidgetError('A Widget must be an object');
    const kind = typeof raw.kind === 'string' ? kindOf(raw.kind) : null;
    if (!kind) throw new InvalidWidgetError(`Unknown Widget kind: ${String(raw.kind)}`);
    const width = raw.width ?? 'full';
    if (width !== 'full' && width !== 'half') throw new InvalidWidgetError(`Unknown Widget width: ${String(width)}`);
    if (raw.id !== undefined && (typeof raw.id !== 'string' || !raw.id)) throw new InvalidWidgetError('A Widget id must be text');
    return { id: raw.id ?? randomUUID(), kind: raw.kind!, settings: kind.check(raw.settings), width };
  });
}

/** Everything the builder can add for a Household, in the Registry's order. */
export function palette(members: Member[]): PaletteEntry[] {
  return Object.entries(REGISTRY).flatMap(([name, k]) => {
    const kind = k as unknown as AnyKind;
    return kind.offers?.(members) ?? [{ kind: name, label: kind.label, settings: kind.defaultSettings }];
  });
}

/** The Member a Widget shows, for checking it belongs to the Dashboard's Household. */
export function memberOf(w: Widget): string | null {
  return kindOf(w.kind)?.memberOf?.(w.settings) ?? null;
}

/** What a new Dashboard starts with, so a new Device is never blank. */
export const STARTER_WIDGETS: WidgetInput[] = [
  { kind: 'date' },
  { kind: 'weather', settings: weather.defaultSettings },
  { kind: 'everyone-day' },
];
