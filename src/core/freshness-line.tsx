import type { RenderContext } from './widgets/widget';

/*
 * How fresh the Dashboard's data is belongs to the Dashboard, not to any Widget (ADR 0003): the Date Widget
 * draws it under the date, and without one the Dashboard draws it at the top.
 */

/** When the data was last updated and, past the Household's threshold, that it may be out of date. */
export function FreshnessLine({ updatedLabel, stale }: RenderContext) {
  if (!updatedLabel && !stale) return null;
  return (
    <header style={{ display: 'flex', alignItems: 'center', fontSize: 22, marginTop: 6 }}>
      {updatedLabel && <span>{updatedLabel}</span>}
      {stale && <strong style={{ marginLeft: updatedLabel ? 16 : 0, padding: '2px 10px', background: '#000', color: '#fff' }}>May be out of date</strong>}
    </header>
  );
}

/** The freshness line's height when it stands alone at the top, measured from the drawn picture. */
export const FRESHNESS_HEIGHT = 40;
