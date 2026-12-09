import 'server-only';
import type { DailyForecast, WeatherLocation, WeatherProvider } from '@/core/weather';

// Open-Meteo: free, no API key. Only the Household's chosen place (and its coordinates) is sent.

/** WMO weather interpretation codes, as Open-Meteo reports them, in a few words. */
const CONDITIONS: Record<number, string> = {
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

async function getJson<T>(url: URL): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Open-Meteo returned ${res.status}`);
  return (await res.json()) as T;
}

export const openMeteoProvider: WeatherProvider = {
  async dailyForecast({ latitude, longitude }, timeZone) {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      timezone: timeZone,
      forecast_days: '3',
    }).toString();
    const { daily } = await getJson<{
      daily: {
        time: string[];
        weather_code: (number | null)[];
        temperature_2m_max: (number | null)[];
        temperature_2m_min: (number | null)[];
        precipitation_probability_max?: (number | null)[];
      };
    }>(url);
    const days: DailyForecast[] = [];
    daily.time.forEach((date, i) => {
      const [high, low] = [daily.temperature_2m_max[i], daily.temperature_2m_min[i]];
      if (high == null || low == null) return;
      const code = daily.weather_code[i];
      days.push({
        date,
        highC: high,
        lowC: low,
        precipitationChance: daily.precipitation_probability_max?.[i] ?? null,
        condition: (code != null && CONDITIONS[code]) || '',
      });
    });
    return days;
  },
};

/** The best match for a place name a Guardian typed, e.g. "Springfield, Illinois". */
export async function findPlace(query: string): Promise<WeatherLocation | null> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name: query, count: '1', language: 'en', format: 'json' }).toString();
  const { results } = await getJson<{ results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] }>(url);
  const place = results?.[0];
  if (!place) return null;
  const name = [place.name, place.admin1 ?? place.country].filter(Boolean).join(', ');
  return { name, latitude: place.latitude, longitude: place.longitude };
}
