/**
 * Workspace Setup — one surface for the whole setup path:
 * Organisation → its owner → its people → their access → the records they touch.
 *
 * Every screen folded in here keeps its own route as a deep link; this page
 * only wraps them so the task order is visible instead of implied.
 */
import { lazy, Suspense } from 'react';
import { Link, useNavigate, useSearch } from '@/lib/router-compat';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { PageHeader } from '@/components/layout/PageHeader';
import { Building2, Users, ShieldCheck, BookUser, Link2 } from 'lucide-react';
import { useRole } from '@/hooks/useRole';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';

const Organisations = lazy(() => import('@/pages/Organisations'));
const TeamManagement = lazy(() => import('@/pages/TeamManagement'));
const AdminRolePermissions = lazy(() => import('@/pages/AdminRolePermissions'));
const Settings = lazy(() => import('@/pages/Settings'));
const AdminIdentity = lazy(() => import('@/pages/AdminIdentity'));

type TabKey = 'organisations' | 'people' | 'access' | 'records' | 'identity';

const STEPS = [
  { n: 1, label: 'Organisation', tab: 'organisations' as TabKey },
  { n: 2, label: 'Owner', tab: 'organisations' as TabKey },
  { n: 3, label: 'People', tab: 'people' as TabKey },
  { n: 4, label: 'Access', tab: 'access' as TabKey },
];

export default function WorkspaceSetup() {
  useDocumentTitle('Workspace Setup');
  const { isAdmin } = useRole();
  const navigate = useNavigate();
  const search = (useSearch({ strict: false }) ?? {}) as { tab?: string };
  const tab = (search.tab as TabKey) || 'organisations';

  const setTab = (t: string) =>
    navigate({ to: '/workspace-setup', search: { tab: t }, replace: true });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workspace Setup"
        description="Organisation, its owner, its people and their access — in that order."
        icon={Building2}
      />

      {isAdmin && (
        <nav aria-label="Setup order" className="flex flex-wrap items-center gap-2 text-xs">
          {STEPS.map((s, i) => (
            <span key={s.n} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab(s.tab)}
                className="cursor-pointer rounded-full border px-3 py-1 hover:ring-1 hover:ring-ring"
                title={`Go to ${s.label}`}
              >
                <span className="text-muted-foreground">{s.n}.</span> {s.label}
              </button>
              {i < STEPS.length - 1 && <span className="text-muted-foreground">→</span>}
            </span>
          ))}
        </nav>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="organisations" className="gap-1"><Building2 className="h-3.5 w-3.5" /> Organisations</TabsTrigger>
          {isAdmin && <TabsTrigger value="people" className="gap-1"><Users className="h-3.5 w-3.5" /> People</TabsTrigger>}
          {isAdmin && <TabsTrigger value="access" className="gap-1"><ShieldCheck className="h-3.5 w-3.5" /> Access &amp; Roles</TabsTrigger>}
          {isAdmin && <TabsTrigger value="records" className="gap-1"><BookUser className="h-3.5 w-3.5" /> Records</TabsTrigger>}
          {isAdmin && <TabsTrigger value="identity" className="gap-1"><Link2 className="h-3.5 w-3.5" /> Identity Links</TabsTrigger>}
        </TabsList>

        <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
          <TabsContent value="organisations" className="mt-4"><Organisations /></TabsContent>
          {isAdmin && <TabsContent value="people" className="mt-4"><TeamManagement /></TabsContent>}
          {isAdmin && (
            <TabsContent value="access" className="mt-4">
              <AdminRolePermissions />
              <p className="mt-4 text-xs text-muted-foreground">
                Compare every role side by side on{' '}
                <Link to="/admin/permissions-matrix" className="underline">the permissions matrix</Link>.
              </p>
            </TabsContent>
          )}
          {isAdmin && (
            <TabsContent value="records" className="mt-4">
              <Settings />
            </TabsContent>
          )}
          {isAdmin && <TabsContent value="identity" className="mt-4"><AdminIdentity /></TabsContent>}
        </Suspense>
      </Tabs>
    </div>
  );
}
