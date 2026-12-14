import { DateTime } from 'luxon';
import { MAX_NOTE_LENGTH } from './limits';
import { InvalidWidgetError, settingsObject, type WidgetKind } from './widget';

type NoteSettings = { text: string; showUntil: string | null };

/** About how many characters fit on a line of a Note at its size, at half a Kindle's width (the narrowest it draws). */
const CHARS_PER_LINE = 20;

/** A few words a Guardian wrote, shown until the end of its show-until day in the Household's time zone. */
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
  // Margin 22, padding 20 and border 6 around lines of 28px type.
  height: ({ text }) => 48 + Math.ceil(text.length / CHARS_PER_LINE) * 34,
  render: ({ text }) => (
    <div style={{ display: 'flex', marginTop: 22, padding: '10px 14px', border: '3px solid #000', fontSize: 28, lineHeight: 1.2, width: '100%', wordBreak: 'break-word' }}>{text}</div>
  ),
};
