import { describe, expect, it } from 'vitest';
import type { ProviderEvent } from './calendar-provider';
import { createTestHub, pollDashboardHtml, converted } from './test-support';

// Default clock: 2026-12-08 15:00 UTC = Tuesday 9:00 AM in America/Chicago.
async function household(startIso?: string) {
  const t = createTestHub(startIso);
  // These tests are about today; switching to tomorrow in the evening is covered in tomorrow.test.ts.
  const household = await t.hub.households.create({ name: 'The Testers', timeZone: 'America/Chicago', showTomorrowFrom: null });
  const sam = await t.hub.members.add(household.id, { displayName: 'Sam', color: '#336699' });
  const robin = await t.hub.members.add(household.id, { displayName: 'Robin', color: '#993366' });
  const quinn = await t.hub.members.add(household.id, { displayName: 'Quinn', color: '#669933' });
  // Quinn is deliberately not on this Dashboard.
  const dashboard = await t.hub.dashboards.create(household.id, { name: 'Hallway', widgets: converted([sam.id, robin.id]) });
  const { credential } = await t.hub.devices.create(household.id, { dashboardId: dashboard.id, width: 758, height: 1024, orientation: 'portrait' });

  const connect = async (ref: string, memberIds: string[] | 'everyone', events: ProviderEvent[]) => {
    t.calendars.setEvents(ref, events);
    return t.hub.calendars.connect(household.id, { providerRef: ref, name: ref, memberIds });
  };
  const view = async () => (await pollDashboardHtml(t.hub, credential)).text;
  return { ...t, household, sam, robin, quinn, connect, view };
}

const timed = (id: string, title: string, start: string, end: string, extra: Partial<ProviderEvent> = {}): ProviderEvent => ({
  id,
  title,
  start: { dateTime: start },
  end: { dateTime: end },
  ...extra,
});
const allDay = (id: string, title: string, start: string, endExclusive: string): ProviderEvent => ({
  id,
  title,
  start: { date: start },
  end: { date: endExclusive },
});

/** The lines of the rendered Dashboard from one group heading up to the next heading in `headings`. */
function section(text: string, heading: string, headings = ['Sam', 'Robin', 'Everyone']) {
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) throw new Error(`no "${heading}" group in:\n${text}`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => headings.includes(l));
  return end === -1 ? rest : rest.slice(0, end);
}

describe('Dashboard content', () => {
  it("shows today's date in the Household's time zone", async () => {
    const t = await household();
    expect(await t.view()).toContain('Tuesday, December 8');
  });

  it('lists all-day Events first, then timed Events in start order', async () => {
    const t = await household();
    await t.connect('gcal:sam', [t.sam.id], [
      timed('a', 'Soccer', '2026-12-08T17:00:00-06:00', '2026-12-08T18:00:00-06:00'),
      timed('b', 'Dentist', '2026-12-08T10:30:00-06:00', '2026-12-08T11:00:00-06:00'),
      allDay('c', 'Field trip', '2026-12-08', '2026-12-09'),
    ]);
    expect(section(await t.view(), 'Sam')).toEqual(['All day Field trip', '10:30 AM – 11:00 AM Dentist', '5:00 PM – 6:00 PM Soccer']);
  });

  it('shows Events mapped to everyone once, in their own group', async () => {
    const t = await household();
    await t.connect('gcal:family', 'everyone', [timed('a', 'Family dinner', '2026-12-08T18:00:00-06:00', '2026-12-08T19:00:00-06:00')]);
    const text = await t.view();
    expect(section(text, 'Everyone')).toEqual(['6:00 PM – 7:00 PM Family dinner']);
    expect(text.match(/Family dinner/g)).toHaveLength(1);
  });

  it('shows a Calendar mapped to several Members under each Member on the Dashboard, and never shows other Members', async () => {
    const t = await household();
    await t.connect('gcal:kids', [t.sam.id, t.robin.id, t.quinn.id], [timed('a', 'Swim', '2026-12-08T16:00:00-06:00', '2026-12-08T17:00:00-06:00')]);
    await t.connect('gcal:quinn', [t.quinn.id], [timed('b', 'Quinn secret', '2026-12-08T12:00:00-06:00', '2026-12-08T13:00:00-06:00')]);
    const text = await t.view();
    expect(section(text, 'Sam')).toContain('4:00 PM – 5:00 PM Swim');
    expect(section(text, 'Robin')).toContain('4:00 PM – 5:00 PM Swim');
    expect(text).not.toContain('Quinn');
  });

  it('shows private Events only as Busy', async () => {
    const t = await household();
    await t.connect('gcal:sam', [t.sam.id], [
      timed('a', 'Therapy', '2026-12-08T13:00:00-06:00', '2026-12-08T14:00:00-06:00', { visibility: 'private' }),
    ]);
    const text = await t.view();
    expect(section(text, 'Sam')).toEqual(['1:00 PM – 2:00 PM Busy']);
    expect(text).not.toContain('Therapy');
  });

  it('leaves out cancelled Events', async () => {
    const t = await household();
    await t.connect('gcal:sam', [t.sam.id], [
      timed('a', 'Practice', '2026-12-08T16:00:00-06:00', '2026-12-08T17:00:00-06:00', { status: 'cancelled' }),
    ]);
    expect(await t.view()).not.toContain('Practice');
  });

  it('says nothing is scheduled for a Member with no Events today', async () => {
    const t = await household();
    await t.connect('gcal:sam', [t.sam.id], [timed('a', 'Tomorrow thing', '2026-12-09T10:00:00-06:00', '2026-12-09T11:00:00-06:00')]);
    expect(section(await t.view(), 'Robin')).toEqual(['Nothing scheduled']);
    expect(section(await t.view(), 'Sam')).toEqual(['Nothing scheduled']);
  });

  it('shows multi-day Events and Events that started yesterday on today', async () => {
    const t = await household();
    await t.connect('gcal:sam', [t.sam.id], [
      allDay('trip', 'Camping trip', '2026-12-07', '2026-12-10'),
      timed('sleep', 'Sleepover', '2026-12-07T19:00:00-06:00', '2026-12-08T10:00:00-06:00'),
      allDay('done', 'Ended yesterday', '2026-12-07', '2026-12-08'),
    ]);
    const sam = section(await t.view(), 'Sam');
    expect(sam).toContain('All day Camping trip');
    expect(sam).toContain('Until 10:00 AM Sleepover');
    expect(sam.join('\n')).not.toContain('Ended yesterday');
  });

  it('shows a timed Event covering the whole of today as all day', async () => {
    const t = await household();
    await t.connect('gcal:sam', [t.sam.id], [timed('a', 'Visiting grandma', '2026-12-07T18:00:00-06:00', '2026-12-09T12:00:00-06:00')]);
    expect(section(await t.view(), 'Sam')).toEqual(['All day Visiting grandma']);
  });

  it('lists an Event that started yesterday before Events that start today', async () => {
    const t = await household();
    await t.connect('gcal:sam', [t.sam.id], [
      timed('a', 'Breakfast', '2026-12-08T07:00:00-06:00', '2026-12-08T08:00:00-06:00'),
      timed('b', 'Sleepover', '2026-12-07T19:00:00-06:00', '2026-12-08T10:00:00-06:00'),
    ]);
    expect(section(await t.view(), 'Sam')).toEqual(['Until 10:00 AM Sleepover', '7:00 AM – 8:00 AM Breakfast']);
  });

  it('keeps Events that already ended today on the Dashboard', async () => {
    const t = await household();
    await t.connect('gcal:sam', [t.sam.id], [timed('a', 'Breakfast club', '2026-12-08T07:00:00-06:00', '2026-12-08T08:00:00-06:00')]);
    expect(section(await t.view(), 'Sam')).toEqual(['7:00 AM – 8:00 AM Breakfast club']);
  });

  it('shows an Event once per Member when it appears in two Calendars', async () => {
    const t = await household();
    const lesson = timed('x', 'Piano lesson', '2026-12-08T16:00:00-06:00', '2026-12-08T16:45:00-06:00');
    await t.connect('gcal:sam', [t.sam.id], [lesson]);
    await t.connect('gcal:robin', [t.sam.id, t.robin.id], [{ ...lesson, id: 'y' }]);
    const text = await t.view();
    expect(section(text, 'Sam')).toEqual(['4:00 PM – 4:45 PM Piano lesson']);
    expect(section(text, 'Robin')).toEqual(['4:00 PM – 4:45 PM Piano lesson']);
  });

  it('shortens long titles and notes how many Events did not fit', async () => {
    const t = await household();
    const events = Array.from({ length: 9 }, (_, i) =>
      timed(`e${i}`, `Event ${i + 1}`, `2026-12-08T${String(10 + i).padStart(2, '0')}:00:00-06:00`, `2026-12-08T${String(10 + i).padStart(2, '0')}:30:00-06:00`),
    );
    events[0].title = 'A remarkably long event title that would never fit on one line of the screen';
    await t.connect('gcal:sam', [t.sam.id], events);
    const sam = section(await t.view(), 'Sam');
    expect(sam[0]).toBe('10:00 AM – 10:30 AM A remarkably long event title that wou…');
    expect(sam).toHaveLength(7);
    expect(sam[6]).toBe('+3 more');
  });

  it('shows times correctly on the day daylight saving time ends', async () => {
    // 2026-11-01: US clocks fall back at 2:00 AM. 15:00 UTC is 9:00 AM CST.
    const t = await household('2026-11-01T15:00:00Z');
    await t.connect('gcal:sam', [t.sam.id], [timed('a', 'Brunch', '2026-11-01T16:00:00Z', '2026-11-01T17:00:00Z')]);
    expect(section(await t.view(), 'Sam')).toEqual(['10:00 AM – 11:00 AM Brunch']);
  });

  it("rolls over to the next day at midnight in the Household's time zone", async () => {
    // 05:59 UTC on Dec 9 is 11:59 PM Dec 8 in Chicago.
    const t = await household('2026-12-09T05:59:00Z');
    await t.connect('gcal:sam', [t.sam.id], [
      timed('a', 'Tonight', '2026-12-08T20:00:00-06:00', '2026-12-08T21:00:00-06:00'),
      timed('b', 'Tomorrow morning', '2026-12-09T08:00:00-06:00', '2026-12-09T09:00:00-06:00'),
    ]);
    let text = await t.view();
    expect(text).toContain('Tuesday, December 8');
    expect(text).toContain('Tonight');
    expect(text).not.toContain('Tomorrow morning');

    t.clock.advanceMinutes(2);
    text = await t.view();
    expect(text).toContain('Wednesday, December 9');
    expect(text).toContain('Tomorrow morning');
    expect(text).not.toContain('Tonight');
  });
});
