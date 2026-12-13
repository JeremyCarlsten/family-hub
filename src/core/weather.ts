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
  /** The forecast for each local hour of the day; absent in forecasts saved before Right now existed. */
  hours?: HourlyForecast[] | null;
}

/** The forecast for one local hour (0–23) of a day. */
export interface HourlyForecast {
  hour: number;
  tempC: number;
  /** Apparent temperature: what it feels like with wind and humidity. */
  feelsLikeC: number | null;
}

/** How a weather Widget reads. A Dashboard without weather has no weather Widget. */
export type WeatherStyle = 'forecast' | 'right-now';
export const WEATHER_STYLES: WeatherStyle[] = ['forecast', 'right-now'];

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
export type DashboardWeather = ForecastWeather | RightNowWeather;

/** The Forecast Weather Style: the shown day's high and low, conditions, rain and wind. */
export interface ForecastWeather {
  style: 'forecast';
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

/** The Right now Weather Style: the temperature at this hour, then the shown day's high. */
export interface RightNowWeather {
  style: 'right-now';
  /** e.g. "41°" */
  now: string;
  /** e.g. "34°"; null when it is within 2° of the temperature, so it only shows when it says something. */
  feelsLike: string | null;
  /** e.g. "High 52°", or "Tomorrow high 30°" once the Dashboard shows tomorrow. */
  high: string;
  /** The shown day's weather, like the high beside it. */
  icon: WeatherIcon | null;
  rain: string | null;
}

/** Feels-like within this many degrees of the temperature isn't worth the room. */
const FEELS_LIKE_MIN_DIFFERENCE = 2;

const inUnit = (c: number, unit: TemperatureUnit) => Math.round(unit === 'fahrenheit' ? (c * 9) / 5 + 32 : c);
const degrees = (c: number, unit: TemperatureUnit) => `${inUnit(c, unit)}°`;
const rainOf = (day: DailyForecast) => (day.precipitationChance == null ? null : `${Math.round(day.precipitationChance)}% rain`);

export function describeWeather(day: DailyForecast, unit: TemperatureUnit): ForecastWeather {
  const t = (c: number) => degrees(c, unit);
  const wind =
    day.windKph == null
      ? null
      : unit === 'fahrenheit'
        ? `Wind ${Math.round(day.windKph * 0.621371)} mph`
        : `Wind ${Math.round(day.windKph)} km/h`;
  return {
    style: 'forecast',
    high: t(day.highC),
    low: t(day.lowC),
    condition: day.condition,
    icon: day.icon ?? null,
    rain: rainOf(day),
    wind,
  };
}

/**
 * Right now for the shown day, using the forecast for the hour the Dashboard is drawn (`today`, `hour`).
 * The hourly forecast rather than a provider's "current" reading: the Dashboard is redrawn on every Device
 * poll but the forecast is fetched at most hourly, so a reading taken at fetch time could be an hour old,
 * while the hourly forecast moves with the clock at no extra cost. Null when there is no reading for this hour.
 */
export function describeRightNow(
  shown: DailyForecast,
  today: DailyForecast | undefined,
  hour: number,
  unit: TemperatureUnit,
  tomorrow: boolean,
): RightNowWeather | null {
  const reading = today?.hours?.find((h) => h.hour === hour);
  if (!reading) return null;
  const now = inUnit(reading.tempC, unit);
  const feels = reading.feelsLikeC == null ? null : inUnit(reading.feelsLikeC, unit);
  return {
    style: 'right-now',
    now: `${now}°`,
    feelsLike: feels == null || Math.abs(feels - now) <= FEELS_LIKE_MIN_DIFFERENCE ? null : `${feels}°`,
    high: `${tomorrow ? 'Tomorrow high' : 'High'} ${degrees(shown.highC, unit)}`,
    icon: shown.icon ?? null,
    rain: rainOf(shown),
  };
}

export const sameLocation = (a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) =>
  a.latitude === b.latitude && a.longitude === b.longitude;
