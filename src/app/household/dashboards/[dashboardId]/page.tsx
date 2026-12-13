import { notFound } from 'next/navigation';
import { NotFoundError } from '@/core/hub';
import { requireGuardian } from '@/server/session';
import { Builder } from './builder';

export const dynamic = 'force-dynamic';

/** A Dashboard's builder: its Widgets in order, a palette to add from, and how Kindles will show it. Guardians only. */
export default async function DashboardBuilderPage({ params }: { params: Promise<{ dashboardId: string }> }) {
  const { hub, householdId } = await requireGuardian();
  const { dashboardId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(dashboardId)) notFound();
  // Another Household's Dashboard is simply not found; anything else is a real error.
  const dashboard = await hub.dashboards.get(householdId, dashboardId).catch((err) => {
    if (err instanceof NotFoundError) notFound();
    throw err;
  });
  const [palette, household] = await Promise.all([hub.dashboards.palette(householdId), hub.households.get(householdId)]);

  return (
    <div className="min-h-dvh">
      <Builder dashboardId={dashboard.id} name={dashboard.name} saved={dashboard.widgets} palette={palette} hasWeatherPlace={Boolean(household?.weatherLocation)} />
    </div>
  );
}
