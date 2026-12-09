import type { WeatherIcon } from '@/core/weather';

/** WMO weather interpretation codes, as Open-Meteo reports them, in a few words. */
export const CONDITIONS: Record<number, string> = {
  0: 'Clear',
  1: 'Mostly clear',
  2: 'Partly cloudy',
  3: 'Cloudy',
  45: 'Fog',
  48: 'Freezing fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Showers',
  81: 'Showers',
  82: 'Heavy showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorms',
  96: 'Thunderstorms, hail',
  99: 'Thunderstorms, hail',
};

export function iconFor(code: number | null): WeatherIcon | null {
  if (code == null) return null;
  if (code <= 1) return 'clear';
  if (code === 2) return 'partly-cloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'thunder';
  return null;
}

/** The hours a Dashboard's day covers for weather: 7 AM up to 9 PM. Overnight weather doesn't label the day. */
const WAKING = { from: 7, to: 21 };

/** Drizzle, rain, snow, showers and thunderstorms: worth knowing about even if only for an hour. */
const isWet = (code: number) => code >= 51;

/**
 * One WMO code for a day, from its hourly codes (midnight first): the most severe wet weather during
 * waking hours if there is any, otherwise whatever covers most of those hours (the cloudier on a tie).
 * Null when there are no hourly codes to go on.
 */
export function daytimeCode(hours: (number | null)[]): number | null {
  const waking = hours.slice(WAKING.from, WAKING.to).filter((c): c is number => c != null);
  if (!waking.length) return null;
  const wet = waking.filter(isWet);
  if (wet.length) return Math.max(...wet);
  const counts = new Map<number, number>();
  for (const c of waking) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts].sort(([a, n], [b, m]) => m - n || b - a)[0][0];
}
