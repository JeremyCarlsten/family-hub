import 'server-only';
import type { DailyForecast, HourlyForecast, WeatherLocation, WeatherProvider } from '@/core/weather';
import { CONDITIONS, daytimeCode, iconFor } from './weather-codes';

// Open-Meteo: free, no API key. Only the Household's chosen place (and its coordinates) is sent.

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
      hourly: 'weather_code,temperature_2m,apparent_temperature',
      timezone: timeZone,
      forecast_days: '3',
    }).toString();
    const { daily, hourly } = await getJson<{
      daily: {
        time: string[];
        weather_code: (number | null)[];
        temperature_2m_max: (number | null)[];
        temperature_2m_min: (number | null)[];
        precipitation_probability_max?: (number | null)[];
        wind_speed_10m_max?: (number | null)[];
      };
      hourly?: {
        time: string[];
        weather_code: (number | null)[];
        temperature_2m?: (number | null)[];
        apparent_temperature?: (number | null)[];
      };
    }>(url);
    // Hourly codes and temperatures by local date ("2026-12-09T13:00" → "2026-12-09"), midnight first.
    const hoursOf = new Map<string, (number | null)[]>();
    const tempsOf = new Map<string, HourlyForecast[]>();
    hourly?.time.forEach((t, i) => {
      const date = t.slice(0, 10);
      hoursOf.set(date, [...(hoursOf.get(date) ?? []), hourly.weather_code[i]]);
      const tempC = hourly.temperature_2m?.[i];
      if (tempC == null) return;
      const reading = { hour: Number(t.slice(11, 13)), tempC, feelsLikeC: hourly.apparent_temperature?.[i] ?? null };
      tempsOf.set(date, [...(tempsOf.get(date) ?? []), reading]);
    });
    const days: DailyForecast[] = [];
    daily.time.forEach((date, i) => {
      const [high, low] = [daily.temperature_2m_max[i], daily.temperature_2m_min[i]];
      if (high == null || low == null) return;
      // The daily code is the worst hour of the whole day, so two foggy hours at 1 AM would label it "Fog".
      const code = daytimeCode(hoursOf.get(date) ?? []) ?? daily.weather_code[i];
      days.push({
        date,
        highC: high,
        lowC: low,
        precipitationChance: daily.precipitation_probability_max?.[i] ?? null,
        condition: (code != null && CONDITIONS[code]) || '',
        icon: iconFor(code),
        windKph: daily.wind_speed_10m_max?.[i] ?? null,
        hours: tempsOf.get(date) ?? null,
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
