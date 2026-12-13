import { cloneElement } from 'react';
import { toStaticHtml } from './static-html';
import type { DashboardContent, LoadedWidget } from './dashboard';
import { kindOf } from './widgets/registry';
import type { RenderContext } from './widgets/widget';

/** Widgets drawn one after another (day Widgets) share a flow, two to a row on a wide screen. */
const FLOWING = new Set(['member-day', 'everyone-day']);

/**
 * Group the Widgets into the rows the picture is drawn in. A Weather Widget straight after the Date
 * sits in the Date's top-right corner, so converted Dashboards look as they always have.
 */
function rowsOf(widgets: LoadedWidget[]): { flow: boolean; widgets: LoadedWidget[] }[] {
  const rows: { flow: boolean; widgets: LoadedWidget[] }[] = [];
  for (const w of widgets) {
    const last = rows.at(-1);
    const flow = FLOWING.has(w.kind);
    if (last && flow && last.flow) last.widgets.push(w);
    else if (last && w.kind === 'weather' && last.widgets.length === 1 && last.widgets[0].kind === 'date') last.widgets.push(w);
    else rows.push({ flow, widgets: [w] });
  }
  return rows;
}

function draw(w: LoadedWidget, ctx: RenderContext, key: number) {
  const kind = kindOf(w.kind);
  // Keyed in place rather than wrapped: the PNG engine lays a wrapper out as a box of its own.
  return kind ? cloneElement(kind.render(w.data, ctx), { key }) : null;
}

/**
 * Every rendering walks the Dashboard's Widgets in order (in two columns on a wide screen). Styles are inline flexbox
 * only, so the same tree renders as plain HTML (no JavaScript, old browsers) and as an image.
 */
export function DashboardView({ content, columns = 1 }: { content: DashboardContent; columns?: 1 | 2 }) {
  const ctx: RenderContext = { updatedLabel: content.updatedLabel, stale: content.stale, columns };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', fontFamily: 'sans-serif', color: '#000', background: '#fff', padding: 28, width: '100%', height: '100%', overflow: 'hidden' }}>
      {rowsOf(content.widgets).map((row, i) =>
        row.flow ? (
          <div key={i} style={{ display: 'flex', flexDirection: columns === 2 ? 'row' : 'column', flexWrap: 'wrap', justifyContent: 'space-between' }}>
            {row.widgets.map((w, j) => draw(w, ctx, j))}
          </div>
        ) : (
          <div key={i} style={{ display: 'flex', justifyContent: row.widgets[0].kind === 'weather' ? 'flex-end' : 'space-between', alignItems: 'flex-start', flexShrink: 0 }}>
            {row.widgets.map((w, j) => draw(w, ctx, j))}
          </div>
        ),
      )}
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
