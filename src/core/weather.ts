/** A place a Household gets its forecast for, as the Guardian chose it. */
export interface WeatherLocation {
  name: string;
  latitude: number;
  longitude: number;
}

export type TemperatureUnit = 'fahrenheit' | 'celsius';

/** The kind of weather, for choosing an icon. */
export type WeatherIcon = 'clear' | 'partly-cloudy' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunder';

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
  /** Absent in forecasts saved before icons and wind were recorded. */
  icon?: WeatherIcon | null;
  /** Strongest sustained wind during the day, km/h. */
  windKph?: number | null;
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
  /** e.g. "52°" */
  high: string;
  low: string;
  condition: string;
  icon: WeatherIcon | null;
  /** e.g. "60% rain"; null when the provider gave no chance. */
  rain: string | null;
  /** e.g. "Wind 12 mph", in mph alongside °F and km/h alongside °C; null when unknown. */
  wind: string | null;
}

export function describeWeather(day: DailyForecast, unit: TemperatureUnit): DashboardWeather {
  const t = (c: number) => `${Math.round(unit === 'fahrenheit' ? (c * 9) / 5 + 32 : c)}°`;
  const wind =
    day.windKph == null
      ? null
      : unit === 'fahrenheit'
        ? `Wind ${Math.round(day.windKph * 0.621371)} mph`
        : `Wind ${Math.round(day.windKph)} km/h`;
  return {
    high: t(day.highC),
    low: t(day.lowC),
    condition: day.condition,
    icon: day.icon ?? null,
    rain: day.precipitationChance == null ? null : `${Math.round(day.precipitationChance)}% rain`,
    wind,
  };
}

export const sameLocation = (a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) =>
  a.latitude === b.latitude && a.longitude === b.longitude;
