import { createFileRoute } from "@tanstack/react-router";
import ProtectedRoute from "@/components/ProtectedRoute";
import Storefront from "@/pages/Storefront";
import { useCanManageCatalogue } from "@/hooks/useCanManageCatalogue";

/** The global catalogue is internal: client organisation members are refused even with a matching role. */
function CatalogueGate({ children }: { children: React.ReactNode }) {
  const { loading, allowed } = useCanManageCatalogue();
  if (loading) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;
  if (!allowed) return <div className="p-6 text-sm text-muted-foreground">The Shop catalogue is managed by the internal team. You can still order and request items from the Shop.</div>;
  return <>{children}</>;
}

export const Route = createFileRoute("/_shell/storefront")({
  head: () => ({
    meta: [
      { title: "Shop catalogue · Admin" },
      { name: "description", content: "Manage Shop products, categories and item requests." },
      { property: "og:title", content: "Shop catalogue · Admin" },
      { property: "og:description", content: "Internal Shop catalogue management." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist', 'sales']}>
      <CatalogueGate><Storefront /></CatalogueGate>
    </ProtectedRoute>
  ),
});
