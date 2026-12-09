/**
 * An Event as a calendar provider reports it. Providers return recurring Events already
 * expanded into individual instances (Google's `singleEvents`), so recurrence rules,
 * exceptions and cancellations are resolved before Family Hub sees them.
 */
export interface ProviderEvent {
  id: string;
  title: string;
  /** All-day Events use `date` (YYYY-MM-DD, end exclusive); timed Events use `dateTime` (ISO with offset). */
  start: { date: string } | { dateTime: string };
  end: { date: string } | { dateTime: string };
  /** Private Events are shown only as "Busy". */
  visibility?: 'default' | 'private';
  status?: 'confirmed' | 'tentative' | 'cancelled';
}

export interface CalendarProvider {
  /** Events overlapping the window. `calendarRef` identifies the provider and calendar, e.g. `gcal:<id>`. */
  listEvents(calendarRef: string, window: { from: Date; to: Date }): Promise<ProviderEvent[]>;
}
