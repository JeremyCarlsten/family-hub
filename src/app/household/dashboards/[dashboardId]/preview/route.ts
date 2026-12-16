import { NotFoundError } from '@/core/hub';
import { requireGuardian } from '@/server/session';
import { InvalidWidgetError, type WidgetInput } from '@/core/widgets/widget';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The builder's preview: the picture a Device of the given size would get for the unsaved Widgets in the body. */
export async function POST(request: Request, ctx: { params: Promise<{ dashboardId: string }> }) {
  const { hub, householdId } = await requireGuardian();
  const { dashboardId } = await ctx.params;
  if (!UUID.test(dashboardId)) return new Response('Not found', { status: 404 });
  const body = (await request.json().catch(() => null)) as { widgets?: WidgetInput[]; width?: number; height?: number } | null;
  if (!body || !Array.isArray(body.widgets)) return new Response('Bad request', { status: 400 });
  try {
    const png = await hub.dashboards.previewPng(householdId, dashboardId, { widgets: body.widgets, width: Number(body.width), height: Number(body.height) });
    return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png', 'cache-control': 'private, no-store' } });
  } catch (err) {
    if (err instanceof InvalidWidgetError) return new Response(err.message, { status: 400 });
    if (err instanceof NotFoundError) return new Response('Not found', { status: 404 });
    throw err;
  }
}
