import type { ReactElement } from 'react';
import type { DateTime } from 'luxon';
import type { Household, Member } from '../store';
import type { Occurrence } from '../agenda';
import type { DailyForecast } from '../weather';

export type WidgetWidth = 'full' | 'half';

/** One piece of a Dashboard, stored as plain data in the Dashboard's ordered list (ADR 0001). */
export interface Widget {
  id: string;
  kind: string;
  settings: Record<string, unknown>;
  width: WidgetWidth;
}

/** A Widget as a Guardian saves it; the id is assigned when it is new, the width defaults to full. */
export interface WidgetInput {
  id?: string;
  kind: string;
  settings?: unknown;
  width?: WidgetWidth;
}

/** Something the builder's palette offers to add: a kind with the settings it starts with. */
export interface PaletteEntry {
  kind: string;
  label: string;
  settings: Record<string, unknown>;
}

/** A Widget that cannot be saved: an unknown kind or settings its kind rejects. */
export class InvalidWidgetError extends Error {}

/** The day a Dashboard shows, in the Household's zone. */
export interface ShownDay {
  start: DateTime;
  end: DateTime;
  now: DateTime;
  /** The Dashboard has switched to tomorrow for the evening. */
  tomorrow: boolean;
}

/** What a Widget can draw on while it loads; each source is fetched only if some Widget asks for it. */
export interface LoadContext {
  household: Household;
  day: ShownDay;
  members: Member[];
  /** The shown day's Events from the Calendars mapped to a Member, or to everyone. */
  occurrencesFor(audience: string | 'everyone'): Promise<Occurrence[]>;
  /** The Household's forecast, if it has a place and one has been fetched. */
  weather(): Promise<DailyForecast[] | null>;
}

/** Dashboard-wide facts a Widget may show but does not decide. */
export interface RenderContext {
  /** e.g. "Updated 9:00 AM", from the oldest Calendar feeding this Dashboard; null when it has none. */
  updatedLabel: string | null;
  /** The data is older than the Household's threshold. */
  stale: boolean;
}

/**
 * One kind of Widget (ADR 0002). A stored Widget stays plain data; its kind gives it behaviour.
 * `render` uses inline flexbox only, so the same tree renders as plain HTML and as a PNG.
 */
export interface WidgetKind<S extends Record<string, unknown>, D> {
  label: string;
  defaultSettings: S;
  /** The settings as this kind keeps them; throws InvalidWidgetError when they make no sense. */
  check(settings: unknown): S;
  /** How it appears in the builder's palette; by default once, as its label with its default settings. */
  offers?(members: Member[]): PaletteEntry[];
  /** The Member whose Calendars it shows, if any, so saves can refuse another Household's Member. */
  memberOf?(settings: S): string | null;
  /** Gather what it shows for the shown day; null when it has nothing to show. The result must be JSON. */
  load(settings: S, ctx: LoadContext): Promise<D | null>;
  /** Roughly how tall its drawing is, in pixels, so the layout can balance columns (ADR 0003). */
  height(data: D): number;
  /** The same data giving up a little content to take less room, or null when it can't (ADR 0003). */
  shrink?(data: D): D | null;
  render(data: D, ctx: RenderContext): ReactElement;
}

/** Settings that must be a plain object; anything else is refused. */
export function settingsObject(settings: unknown): Record<string, unknown> {
  if (settings === undefined) return {};
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) throw new InvalidWidgetError('Widget settings must be an object');
  return settings as Record<string, unknown>;
}
