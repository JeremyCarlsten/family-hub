import { cloneElement } from 'react';
import { toStaticHtml } from './static-html';
import type { DashboardContent, LoadedWidget } from './dashboard';
import { FRESHNESS_HEIGHT, FreshnessLine } from './freshness-line';
import { kindOf } from './widgets/registry';
import type { RenderContext } from './widgets/widget';

/**
 * The pieces the picture is drawn from, in order: a Widget alone, two half-width Widgets side by side,
 * or the Date with a Weather straight after it in its top-right corner (so converted Dashboards look as
 * they always have).
 */
type Piece = { kind: 'alone' | 'corner' | 'pair'; widgets: LoadedWidget[] };

function piecesOf(widgets: LoadedWidget[], pairHalves: boolean): Piece[] {
  const pieces: Piece[] = [];
  for (const w of widgets) {
    const last = pieces.at(-1);
    if (last?.kind === 'alone' && last.widgets[0].kind === 'date' && w.kind === 'weather') {
      last.kind = 'corner';
      last.widgets.push(w);
    } else if (pairHalves && last?.kind === 'alone' && last.widgets[0].width === 'half' && w.width === 'half') {
      last.kind = 'pair';
      last.widgets.push(w);
    } else {
      pieces.push({ kind: 'alone', widgets: [w] });
    }
  }
  return pieces;
}

const heightOf = (w: LoadedWidget) => kindOf(w.kind)?.height(w.data as never) ?? 0;
const pieceHeight = (p: Piece) => Math.max(...p.widgets.map(heightOf));

/** Split the pieces, in order, into a left and a right column whose heights are as close as can be. */
function balance(pieces: Piece[]): [Piece[], Piece[]] {
  const heights = pieces.map(pieceHeight);
  const total = heights.reduce((a, b) => a + b, 0);
  let best = pieces.length;
  let bestTaller = total;
  let left = 0;
  for (let i = 0; i <= pieces.length; i++) {
    const taller = Math.max(left, total - left);
    // On a tie the later split wins, so the left column is the taller one.
    if (taller <= bestTaller) [best, bestTaller] = [i, taller];
    left += heights[i] ?? 0;
  }
  return [pieces.slice(0, best), pieces.slice(best)];
}

/** The room the Dashboard's Widgets get: the Device as viewed, less the margins. */
const PADDING = 28;
export interface Room {
  wide: boolean;
  height: number;
}

/** A Dashboard shown on a tall Device of 758×1024 when nothing else is known. */
const PORTRAIT: Room = { wide: false, height: 1024 };

function arrange(widgets: LoadedWidget[], wide: boolean) {
  const pieces = piecesOf(widgets, !wide);
  // A Date at the top spans both columns on a wide Device, as it always has: half as wide, a long date would wrap.
  const top = wide && pieces[0]?.widgets[0].kind === 'date' ? pieces.slice(0, 1) : [];
  const columns = wide ? balance(pieces.slice(top.length)) : [pieces];
  const sum = (ps: Piece[]) => ps.reduce((n, p) => n + pieceHeight(p), 0);
  return { top, columns, height: sum(top) + Math.max(...columns.map(sum)) };
}

const shrunk = (w: LoadedWidget): LoadedWidget | null => {
  const smaller = kindOf(w.kind)?.shrink?.(w.data as never);
  return smaller == null ? null : { ...w, data: smaller };
};

/**
 * Every Widget stays visible (ADR 0003): while the Widgets are taller than the room, one gives up a little
 * (a day Widget, its last Event), until they fit or nothing more can give. The one that gives up is the
 * one whose loss shortens the drawing most (the busiest day in the tallest column), the taller first on a
 * tie; when no single loss helps yet (two equal halves side by side), the tallest gives up.
 *
 * Heights are each kind's estimate, measured from the PNG engine's drawing. A Device drawing the HTML in
 * other fonts may differ a little; the PNG is what Kindles show.
 */
function fit(widgets: LoadedWidget[], room: Room, reserved: number): LoadedWidget[] {
  let fitted = widgets;
  const available = room.height - 2 * PADDING - reserved;
  let height = arrange(fitted, room.wide).height;
  while (height > available) {
    const options = fitted
      .map((w, i) => ({ i, smaller: shrunk(w), before: heightOf(w) }))
      .flatMap(({ i, smaller, before }) => {
        if (!smaller) return [];
        const next = fitted.map((x, j) => (j === i ? smaller : x));
        return [{ next, height: arrange(next, room.wide).height, before }];
      });
    if (!options.length) break;
    const best = options.reduce((a, b) => (b.height < a.height || (b.height === a.height && b.before > a.before) ? b : a));
    [fitted, height] = [best.next, best.height];
  }
  return fitted;
}

function draw(w: LoadedWidget, ctx: RenderContext, key: number) {
  const kind = kindOf(w.kind);
  // Keyed in place rather than wrapped: the PNG engine lays a wrapper out as a box of its own.
  return kind ? cloneElement(kind.render(w.data, ctx), { key }) : null;
}

function PieceView({ piece, ctx }: { piece: Piece; ctx: RenderContext }) {
  if (piece.kind === 'pair')
    return (
      <div data-place="pair" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexShrink: 0 }}>
        {piece.widgets.map((w, i) => (
          <div key={i} data-place="half" style={{ display: 'flex', width: '48%' }}>
            {draw(w, ctx, 0)}
          </div>
        ))}
      </div>
    );
  const alone = piece.widgets[0];
  return (
    <div style={{ display: 'flex', justifyContent: alone.kind === 'weather' ? 'flex-end' : 'space-between', alignItems: 'flex-start', flexShrink: 0 }}>
      {piece.widgets.map((w, i) => draw(w, ctx, i))}
    </div>
  );
}

/**
 * Every rendering walks the Dashboard's Widgets in order (ADR 0001). A tall Device stacks them, two
 * half-width Widgets in a row side by side; a wide one (after a Date at the top) fills down the left column, then the right, with
 * the columns balanced and half-width ignored. Styles are inline flexbox only, so the same tree renders
 * as plain HTML (no JavaScript, old browsers) and as an image.
 */
export function DashboardView({ content, room = PORTRAIT }: { content: DashboardContent; room?: Room }) {
  const ctx: RenderContext = { updatedLabel: content.updatedLabel, stale: content.stale };
  const { wide } = room;
  // Stale data is never silent (ADR 0003): without a Date Widget to say so, the warning stands at the top.
  const warnAlone = content.stale && !content.widgets.some((w) => w.kind === 'date');
  const { top, columns } = arrange(fit(content.widgets, room, warnAlone ? FRESHNESS_HEIGHT : 0), wide);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', fontFamily: 'sans-serif', color: '#000', background: '#fff', padding: PADDING, width: '100%', height: '100%', overflow: 'hidden' }}>
      {warnAlone && <FreshnessLine {...ctx} />}
      {top.map((piece) => (
        <PieceView key="top" piece={piece} ctx={ctx} />
      ))}
      {wide ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          {columns.map((column, i) => (
            <div key={i} data-place="column" style={{ display: 'flex', flexDirection: 'column', width: '48%' }}>
              {column.map((piece, j) => (
                <PieceView key={j} piece={piece} ctx={ctx} />
              ))}
            </div>
          ))}
        </div>
      ) : (
        columns[0].map((piece, i) => <PieceView key={i} piece={piece} ctx={ctx} />)
      )}
    </div>
  );
}

export function renderDashboardHtml(content: DashboardContent, room: Room = PORTRAIT): string {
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
          <DashboardView content={content} room={room} />
        </body>
      </html>,
    )
  );
}
