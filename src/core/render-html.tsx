import { toStaticHtml } from './static-html';
import type { DashboardContent } from './dashboard';

/**
 * The single layout every rendering uses (in two columns on a wide screen). Styles are inline flexbox only, so the same tree
 * renders as plain HTML (no JavaScript, old browsers) and as an image.
 */
export function DashboardView({ content, columns = 1 }: { content: DashboardContent; columns?: 1 | 2 }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', fontFamily: 'sans-serif', color: '#000', background: '#fff', padding: 28, width: '100%', height: '100%', overflow: 'hidden' }}>
      <h1 style={{ fontSize: 44, margin: 0, flexShrink: 0 }}>{content.dateLabel}</h1>
      {content.weather && (
        <div style={{ display: 'flex', alignItems: 'baseline', fontSize: 28, marginTop: 6, flexShrink: 0 }}>
          <strong>{content.weather.temperatures}</strong>
          <span style={{ marginLeft: 16 }}>{content.weather.condition}</span>
          {content.weather.rain && <span style={{ marginLeft: 16 }}>{content.weather.rain}</span>}
        </div>
      )}
      {(content.updatedLabel || content.stale) && (
        <header style={{ display: 'flex', alignItems: 'center', fontSize: 22, marginTop: 6, flexShrink: 0 }}>
          {content.updatedLabel && <span>{content.updatedLabel}</span>}
          {content.stale && (
            <strong style={{ marginLeft: 16, padding: '2px 10px', background: '#000', color: '#fff' }}>May be out of date</strong>
          )}
        </header>
      )}
      <div style={{ display: 'flex', flexDirection: columns === 2 ? 'row' : 'column', flexWrap: 'wrap', justifyContent: 'space-between' }}>
      {content.groups.map((group) => (
        <section key={group.label} style={{ display: 'flex', flexDirection: 'column', marginTop: 22, flexShrink: 0, width: columns === 2 ? '48%' : '100%' }}>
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
      ))}
      </div>
    </div>
  );
}

export function renderDashboardHtml(content: DashboardContent): string {
  return (
    '<!DOCTYPE html>' +
    toStaticHtml(
      <html lang="en">
        {/* A standalone document for Devices, not a Next.js page. */}
        {/* eslint-disable-next-line @next/next/no-head-element */}
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>Family Hub</title>
        </head>
        <body style={{ margin: 0 }}>
          <DashboardView content={content} />
        </body>
      </html>,
    )
  );
}
