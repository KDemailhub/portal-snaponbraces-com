/**
 * DispatchDashboard — thin alias around <ShipmentsPanel/> so /dispatch keeps working.
 * Canonical surface is /production?tab=shipments.
 */
import { Navigate } from '@/lib/router-compat';
import RoleDashboardOverview from '@/components/dashboard/RoleDashboardOverview';
import ShipmentsPanel from '@/components/production/ShipmentsPanel';

export default function DispatchDashboard() {
  // Soft alias: keep /dispatch URL but render the unified panel inline so
  // bookmarks and notification deep-links continue to resolve.
  void Navigate; // keep import optional in case we want a hard redirect later
  return (
    <div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto">
      <RoleDashboardOverview />
      <div>
        <h1 className="text-2xl font-bold">Dispatch</h1>
        <p className="text-sm text-muted-foreground">Shipments are also available in Production › Shipments.</p>
      </div>
      <ShipmentsPanel />
    </div>
  );
}
