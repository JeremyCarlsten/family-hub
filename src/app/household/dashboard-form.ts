import type { Dashboard } from '@/core/store';
import { WEATHER_STYLES, type WeatherStyle } from '@/core/weather';
import type { WidgetInput } from '@/core/widgets/widget';

/** The Dashboards tab's choices: which Members' days to show, and the Weather Style or no weather. */
export interface DashboardChoices {
  memberIds: string[];
  weather: WeatherStyle | 'off';
}

/**
 * The Widgets the Dashboards tab's form saves: Date, Weather (unless off), one Member's day per chosen
 * Member, then Everyone's day. The same order existing Dashboards were converted to.
 */
export function widgetsFromChoices({ memberIds, weather }: DashboardChoices): WidgetInput[] {
  return [
    { kind: 'date' },
    ...(weather === 'off' ? [] : [{ kind: 'weather', settings: { weatherStyle: weather } }]),
    ...memberIds.map((memberId) => ({ kind: 'member-day', settings: { memberId } })),
    { kind: 'everyone-day' },
  ];
}

/** What the form shows as chosen for a Dashboard's Widgets. */
export function choicesOf(dashboard: Dashboard): DashboardChoices {
  const memberIds = dashboard.widgets.filter((w) => w.kind === 'member-day').map((w) => String(w.settings.memberId));
  const weather = dashboard.widgets.find((w) => w.kind === 'weather');
  const style = WEATHER_STYLES.find((s) => s === weather?.settings.weatherStyle) ?? 'forecast';
  return { memberIds, weather: weather ? style : 'off' };
}

/** The form's choices from a submitted form; an unexpected Weather Style means the default, Forecast. */
export function choicesFromForm(f: FormData): DashboardChoices {
  const style = f.get('weatherStyle');
  return {
    memberIds: f.getAll('memberIds').map(String),
    weather: style === 'off' ? 'off' : (WEATHER_STYLES.find((s) => s === style) ?? 'forecast'),
  };
}
