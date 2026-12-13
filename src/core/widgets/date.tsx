import { settingsObject, type RenderContext, type WidgetKind } from './widget';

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

/** The freshness line's height when it stands alone at the top. */
export const FRESHNESS_HEIGHT = 40;

/** The shown day's date, with when the data was last updated and whether it may be out of date. */
export const date: WidgetKind<Record<string, never>, { dateLabel: string }> = {
  label: 'Date',
  defaultSettings: {},
  check(settings) {
    settingsObject(settings);
    return {};
  },
  async load(_settings, { day }) {
    // "Tomorrow, Thu Dec 10" stays on one line on a portrait Kindle; the full date would wrap.
    return { dateLabel: day.tomorrow ? `Tomorrow, ${day.start.toFormat('ccc LLL d')}` : day.start.toFormat('cccc, LLLL d') };
  },
  // The date line and the updated line under it.
  height: () => 100,
  render: ({ dateLabel }, { updatedLabel, stale }) => (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
      <h1 style={{ fontSize: 44, margin: 0 }}>{dateLabel}</h1>
      <FreshnessLine updatedLabel={updatedLabel} stale={stale} />
    </div>
  ),
};
