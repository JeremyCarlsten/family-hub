import { FreshnessLine } from '../freshness-line';
import { settingsObject, type WidgetKind } from './widget';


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
