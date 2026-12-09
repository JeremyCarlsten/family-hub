import 'server-only';
import { after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHub, type Hub } from '@/core/hub';
import { env } from './env';
import { createGoogleCalendarProvider } from './google-calendar';
import { openMeteoProvider } from './open-meteo';
import { createSupabaseStore } from './supabase-store';
import { serviceClient } from './supabase';

/**
 * A Hub over the given Supabase client. Calendar refreshes always use the service client,
 * since they read server-only tokens.
 */
export function hubFor(db: SupabaseClient): Hub {
  return createHub({
    store: createSupabaseStore(db),
    clock: { now: () => new Date() },
    // Built on first use, so the app runs without Google credentials until a Calendar refreshes.
    calendarProvider: { listEvents: (ref, window) => createGoogleCalendarProvider(env.google, serviceClient()).listEvents(ref, window) },
    weatherProvider: openMeteoProvider,
    renderSecret: env.renderSecret,
    defer: (work) => after(work),
  });
}

/** The Hub for Device requests: service role, scoped by Device credential inside the Hub. */
export const deviceHub = () => hubFor(serviceClient());
