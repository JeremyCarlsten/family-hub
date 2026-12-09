import type { SupabaseClient } from '@supabase/supabase-js';
import type { CalendarProvider, ProviderEvent } from '@/core/calendar-provider';
import { decryptSecret } from './secrets';

export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  tokenKey: string;
}

/** `google:<guardian user id>:<Google calendar id>` */
export const googleCalendarRef = (userId: string, calendarId: string) => `google:${userId}:${calendarId}`;

function parseRef(ref: string) {
  const match = ref.match(/^google:([0-9a-f-]{36}):(.+)$/);
  if (!match) throw new Error('not a Google Calendar reference');
  return { userId: match[1], calendarId: match[2] };
}

export async function exchangeRefreshToken(cfg: GoogleConfig, refreshToken: string): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) throw new Error(`Google token refresh failed (${res.status})`);
  return ((await res.json()) as { access_token: string }).access_token;
}

/** An access token for a Guardian's Google connection, using their stored refresh token. */
export async function googleAccessToken(cfg: GoogleConfig, service: SupabaseClient, userId: string): Promise<string> {
  const { data, error } = await service
    .from('calendar_tokens')
    .select('encrypted_refresh_token')
    .eq('user_id', userId)
    .eq('provider', 'google')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Google Calendar is not connected');
  return exchangeRefreshToken(cfg, decryptSecret(data.encrypted_refresh_token as string, cfg.tokenKey));
}

interface GoogleEvent {
  id: string;
  summary?: string;
  status?: string;
  visibility?: string;
  start: { date?: string; dateTime?: string };
  end: { date?: string; dateTime?: string };
}

export function toProviderEvent(e: GoogleEvent): ProviderEvent {
  return {
    id: e.id,
    title: e.summary ?? '(No title)',
    start: e.start.date ? { date: e.start.date } : { dateTime: e.start.dateTime! },
    end: e.end.date ? { date: e.end.date } : { dateTime: e.end.dateTime! },
    visibility: e.visibility === 'private' || e.visibility === 'confidential' ? 'private' : 'default',
    status: e.status === 'cancelled' ? 'cancelled' : e.status === 'tentative' ? 'tentative' : 'confirmed',
  };
}

/** Reads Google Calendars with each Guardian's own read-only grant. Recurring Events come back expanded. */
export function createGoogleCalendarProvider(cfg: GoogleConfig, service: SupabaseClient): CalendarProvider {
  return {
    async listEvents(calendarRef, window) {
      const { userId, calendarId } = parseRef(calendarRef);
      const token = await googleAccessToken(cfg, service, userId);
      const events: ProviderEvent[] = [];
      let pageToken: string | undefined;
      do {
        const params = new URLSearchParams({
          singleEvents: 'true',
          orderBy: 'startTime',
          timeMin: window.from.toISOString(),
          timeMax: window.to.toISOString(),
          maxResults: '250',
          fields: 'nextPageToken,items(id,summary,status,visibility,start,end)',
        });
        if (pageToken) params.set('pageToken', pageToken);
        const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params}`, {
          headers: { authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`Google Calendar request failed (${res.status})`);
        const body = (await res.json()) as { items?: GoogleEvent[]; nextPageToken?: string };
        events.push(...(body.items ?? []).map(toProviderEvent));
        pageToken = body.nextPageToken;
      } while (pageToken);
      return events;
    },
  };
}

/** The calendars a Guardian can choose to import. */
export async function listGoogleCalendars(accessToken: string): Promise<{ id: string; name: string }[]> {
  const res = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList?fields=items(id,summary,summaryOverride)', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`Google calendar list failed (${res.status})`);
  const body = (await res.json()) as { items?: { id: string; summary: string; summaryOverride?: string }[] };
  return (body.items ?? []).map((c) => ({ id: c.id, name: c.summaryOverride ?? c.summary }));
}
