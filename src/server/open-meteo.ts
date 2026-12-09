import 'server-only';
import type { DailyForecast, WeatherIcon, WeatherLocation, WeatherProvider } from '@/core/weather';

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

function iconFor(code: number | null): WeatherIcon | null {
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
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max',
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
        wind_speed_10m_max?: (number | null)[];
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
        icon: iconFor(code),
        windKph: daily.wind_speed_10m_max?.[i] ?? null,
      });
    });
    return days;
  },
};

const US_ZIP = /^(\d{5})(-\d{4})?$/;

/**
 * The best match for what a Guardian typed: a place name ("Springfield, Illinois") or a US ZIP code
 * ("62701"), which keeps the ZIP in the saved name so it reads back the way it was entered.
 */
export async function findPlace(query: string): Promise<WeatherLocation | null> {
  const zip = query.match(US_ZIP)?.[1];
  const params: Record<string, string> = { name: zip ?? query, count: '1', language: 'en', format: 'json' };
  // Five digits also match postcodes elsewhere (France, Germany…); a ZIP code is American.
  if (zip) params.countryCode = 'US';
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams(params).toString();
  const { results } = await getJson<{ results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] }>(url);
  const place = results?.[0];
  if (!place) return null;
  const name = [place.name, place.admin1 ?? place.country].filter(Boolean).join(', ');
  return { name: zip ? `${name} ${zip}` : name, latitude: place.latitude, longitude: place.longitude };
}
