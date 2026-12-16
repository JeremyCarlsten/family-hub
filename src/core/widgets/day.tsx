import { toGroup, type DashboardGroup } from '../agenda';
import { InvalidWidgetError, settingsObject, type RenderContext, type WidgetKind } from './widget';

/** One day's agenda under its heading. */
function DayAgenda({ group, columns }: { group: DashboardGroup; columns: RenderContext['columns'] }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', marginTop: 22, flexShrink: 0, width: columns === 2 ? '48%' : '100%' }}>
      <h2 style={{ fontSize: 32, margin: 0, borderBottom: '3px solid #000', paddingBottom: 4 }}>{group.label}</h2>
      {group.events.length === 0 ? (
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
  render: (group, ctx) => <DayAgenda group={group} columns={ctx.columns} />,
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
  render: (group, ctx) => <DayAgenda group={group} columns={ctx.columns} />,
};
