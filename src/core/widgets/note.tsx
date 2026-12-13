import { DateTime } from 'luxon';
import { InvalidWidgetError, settingsObject, type WidgetKind } from './widget';

/** Longer than an Event title (which a day Widget cuts at one line), short enough for three lines on a Kindle. */
export const MAX_NOTE_LENGTH = 120;

type NoteSettings = { text: string; showUntil: string | null };

/** About how many characters fit on a line of a Note at its size, at half a Kindle's width (the narrowest it draws). */
const CHARS_PER_LINE = 26;

/** A short message a Guardian wrote, shown until the end of its show-until day in the Household's time zone. */
export const note: WidgetKind<NoteSettings, { text: string }> = {
  label: 'Note',
  defaultSettings: { text: '', showUntil: null },
  check(settings) {
    const { text, showUntil } = settingsObject(settings);
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (!trimmed) throw new InvalidWidgetError('A Note needs some text');
    if (trimmed.length > MAX_NOTE_LENGTH) throw new InvalidWidgetError(`A Note can be at most ${MAX_NOTE_LENGTH} characters`);
    if (showUntil === null || showUntil === undefined || showUntil === '') return { text: trimmed, showUntil: null };
    // A calendar day, as the builder's date field gives it: 2026-12-09.
    if (typeof showUntil !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(showUntil) || !DateTime.fromISO(showUntil).isValid)
      throw new InvalidWidgetError('A Note\'s "show until" must be a date');
    return { text: trimmed, showUntil };
  },
  async load({ text, showUntil }, { day }) {
    // The day is the Household's own: the Note shows through all of its show-until day there.
    if (showUntil && day.now.toISODate()! > showUntil) return null;
    return { text };
  },
  height: ({ text }) => 22 + 24 + Math.ceil(text.length / CHARS_PER_LINE) * 34,
  render: ({ text }) => (
    <div style={{ display: 'flex', marginTop: 22, padding: '10px 14px', border: '3px solid #000', fontSize: 28, lineHeight: 1.2, width: '100%' }}>{text}</div>
  ),
};
