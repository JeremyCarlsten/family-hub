import { requireGuardian } from '@/server/session';

/** A Guardian's preview of a Dashboard, exactly as a Device would render it now. */
export async function GET(_request: Request, ctx: { params: Promise<{ dashboardId: string }> }) {
  const { hub, householdId } = await requireGuardian();
  const { dashboardId } = await ctx.params;
  try {
    const html = await hub.dashboards.previewHtml(householdId, dashboardId);
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
