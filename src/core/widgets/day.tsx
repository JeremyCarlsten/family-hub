import { toGroup, type DashboardGroup } from '../agenda';
import { InvalidWidgetError, settingsObject, type WidgetKind } from './widget';

/** The heading, then a line per Event (or "Nothing scheduled"), then "+N more"; measured from the drawn picture. */
const dayHeight = (g: DashboardGroup) => 72 + (g.events.length || (g.moreCount ? 0 : 1)) * 42 + (g.moreCount > 0 ? 36 : 0);

/** One Event fewer, counted in "+N more". */
const dayShrink = (g: DashboardGroup): DashboardGroup | null =>
  g.events.length ? { ...g, events: g.events.slice(0, -1), moreCount: g.moreCount + 1 } : null;

/** One day's agenda under its heading. */
function DayAgenda({ group }: { group: DashboardGroup }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', marginTop: 22, flexShrink: 0, width: '100%' }}>
      <h2 style={{ fontSize: 32, margin: 0, borderBottom: '3px solid #000', paddingBottom: 4 }}>{group.label}</h2>
      {group.events.length === 0 && group.moreCount === 0 ? (
        <div style={{ display: 'flex', fontSize: 26, marginTop: 8, fontStyle: 'italic' }}>Nothing scheduled</div>
      ) : (
        group.events.map((event, i) => (
          <div key={i} style={{ display: 'flex', fontSize: 26, marginTop: 8, color: event.past ? '#777' : '#000' }}>
            <span style={{ width: 270, flexShrink: 0, whiteSpace: 'nowrap' }}>{event.timeLabel ?? 'All day'} </span>
            <span style={{ flex: 1, overflow: 'hidden', whiteSpace: 'nowrap' }}>{event.title}</span>
          </div>
        ))
      )}
      {group.moreCount > 0 && <div style={{ display: 'flex', fontSize: 24, marginTop: 6 }}>+{group.moreCount} more</div>}
    </section>
  );
}

/** One Member's agenda for the shown day, from the Calendars mapped to them. */
export const memberDay: WidgetKind<{ memberId: string }, DashboardGroup> = {
  label: "Member's day",
  defaultSettings: { memberId: '' },
  check(settings) {
    const { memberId } = settingsObject(settings);
    if (typeof memberId !== 'string' || !memberId) throw new InvalidWidgetError("A Member's day needs a Member");
    return { memberId };
  },
  offers: (members) => members.map((m) => ({ kind: 'member-day', label: `${m.displayName}'s day`, settings: { memberId: m.id } })),
  memberOf: (s) => s.memberId,
  async load({ memberId }, ctx) {
    const member = ctx.members.find((m) => m.id === memberId);
    if (!member) return null;
    return toGroup(member.displayName, member.color, await ctx.occurrencesFor(member.id), ctx.day);
  },
  height: dayHeight,
  shrink: dayShrink,
  render: (group) => <DayAgenda group={group} />,
};

/** Events from Calendars mapped to everyone; shows nothing on a day without any. */
export const everyoneDay: WidgetKind<Record<string, never>, DashboardGroup> = {
  label: "Everyone's day",
  defaultSettings: {},
  check(settings) {
    settingsObject(settings);
    return {};
  },
  async load(_settings, ctx) {
    const occurrences = await ctx.occurrencesFor('everyone');
    return occurrences.length ? toGroup('Everyone', null, occurrences, ctx.day) : null;
  },
  height: dayHeight,
  shrink: dayShrink,
  render: (group) => <DayAgenda group={group} />,
};
