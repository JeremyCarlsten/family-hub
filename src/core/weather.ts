/** A place a Household gets its forecast for, as the Guardian chose it. */
export interface WeatherLocation {
  name: string;
  latitude: number;
  longitude: number;
}

export type TemperatureUnit = 'fahrenheit' | 'celsius';

/** One day of forecast. Temperatures are always Celsius; Dashboards convert to the Household's unit. */
export interface DailyForecast {
  /** Local date in the Household's time zone, YYYY-MM-DD. */
  date: string;
  highC: number;
  lowC: number;
  /** Highest chance of precipitation during the day, 0–100, if the provider reports it. */
  precipitationChance: number | null;
  /** Short description, e.g. "Partly cloudy". */
  condition: string;
}

export interface WeatherProvider {
  /** Daily forecasts starting today, with dates in `timeZone`. */
  dailyForecast(place: { latitude: number; longitude: number }, timeZone: string): Promise<DailyForecast[]>;
}

/** The forecast a Household last fetched, for one place. */
export interface WeatherRecord {
  householdId: string;
  latitude: number;
  longitude: number;
  days: DailyForecast[] | null;
  fetchedAt: Date | null;
  attemptedAt: Date;
  error: string | null;
}

/** A forecast is refreshed when a Device polls and it is older than this. */
export const WEATHER_REFRESH_MINUTES = 60;

/** How the weather reads on a Dashboard. */
export interface DashboardWeather {
  /** e.g. "52° / 38°" (high / low) */
  temperatures: string;
  condition: string;
  /** e.g. "60% rain"; null when the provider gave no chance. */
  rain: string | null;
}

export function describeWeather(day: DailyForecast, unit: TemperatureUnit): DashboardWeather {
  const t = (c: number) => `${Math.round(unit === 'fahrenheit' ? (c * 9) / 5 + 32 : c)}°`;
  return {
    temperatures: `${t(day.highC)} / ${t(day.lowC)}`,
    condition: day.condition,
    rain: day.precipitationChance == null ? null : `${Math.round(day.precipitationChance)}% rain`,
  };
}

export const sameLocation = (a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) =>
  a.latitude === b.latitude && a.longitude === b.longitude;
