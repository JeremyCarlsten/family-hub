import { notFound } from 'next/navigation';
import { requireGuardian } from '@/server/session';
import { Builder } from './builder';

export const dynamic = 'force-dynamic';

/** A Dashboard's builder: its Widgets in order, a palette to add from, and how Kindles will show it. Guardians only. */
export default async function DashboardBuilderPage({ params }: { params: Promise<{ dashboardId: string }> }) {
  const { hub, householdId } = await requireGuardian();
  const { dashboardId } = await params;
  const dashboard = await hub.dashboards.get(householdId, dashboardId).catch(() => null);
  if (!dashboard) notFound();
  const palette = await hub.dashboards.palette(householdId);

  return (
    <div className="min-h-dvh">
      <Builder dashboardId={dashboard.id} name={dashboard.name} saved={dashboard.widgets} palette={palette} />
    </div>
  );
}
