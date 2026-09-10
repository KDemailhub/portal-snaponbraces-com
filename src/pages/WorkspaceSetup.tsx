/**
 * Workspace Setup — one surface for the whole setup path:
 * Organisation → its owner → its people → their access → the records they touch.
 *
 * Every screen folded in here keeps its own route as a deep link; this page
 * only wraps them so the task order is visible instead of implied.
 */
import { lazy, Suspense } from 'react';
import { Link, useNavigate, useSearchParams } from '@/lib/router-compat';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { PageHeader } from '@/components/layout/PageHeader';
import { Building2, Users, ShieldCheck, BookUser, Link2, CircleDot } from 'lucide-react';
import { useRole } from '@/hooks/useRole';
import { useOrgRole } from '@/hooks/useOrgRole';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import SetupStepper from '@/components/workspace/SetupStepper';
import OrgProfileCard from '@/components/admin/OrgProfileCard';
import ZeroAccessPeoplePanel from '@/components/workspace/ZeroAccessPeoplePanel';
import WhatAreYouSettingUp from '@/components/workspace/WhatAreYouSettingUp';
import LookAlikeNamesPanel from '@/components/workspace/LookAlikeNamesPanel';


const Organisations = lazy(() => import('@/pages/Organisations'));
const TeamManagement = lazy(() => import('@/pages/TeamManagement'));
const AdminRolePermissions = lazy(() => import('@/pages/AdminRolePermissions'));
const Settings = lazy(() => import('@/pages/Settings'));
const AdminIdentity = lazy(() => import('@/pages/AdminIdentity'));
const CirclesTab = lazy(() => import('@/components/circles/CirclesTab'));

type TabKey = 'organisations' | 'people' | 'circles' | 'access' | 'records' | 'identity';

export default function WorkspaceSetup() {
  useDocumentTitle('Workspace Setup');
  const { isAdmin } = useRole();
  const { memberships } = useOrgRole();
  // Circles are managed by platform admins and by owner/admin/manager of an
  // organisation. Everyone else never sees the tab; the database refuses them
  // regardless.
  const canSeeCircles =
    isAdmin || memberships.some((m) => ['owner', 'admin', 'manager'].includes(m.role));
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const tab = ((params.get('tab') as TabKey) || 'organisations') as TabKey;

  const setTab = (t: string) => navigate(`/workspace-setup?tab=${t}`, { replace: true });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workspace Setup"
        description="Organisation, its owner, its people and their access — in that order."
      />

      {/* Only a platform admin has every destination the chooser points at. */}
      {isAdmin && <WhatAreYouSettingUp onGo={setTab} />}

      <SetupStepper
        visibleOrgIds={isAdmin ? [] : memberships.map((m) => m.org_id)}
        onGo={setTab}
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="organisations" className="gap-1"><Building2 className="h-3.5 w-3.5" /> Organisations</TabsTrigger>
          {isAdmin && <TabsTrigger value="people" className="gap-1"><Users className="h-3.5 w-3.5" /> People</TabsTrigger>}
          {canSeeCircles && <TabsTrigger value="circles" className="gap-1"><CircleDot className="h-3.5 w-3.5" /> Circles</TabsTrigger>}
          {isAdmin && <TabsTrigger value="access" className="gap-1"><ShieldCheck className="h-3.5 w-3.5" /> Access &amp; Roles</TabsTrigger>}
          {isAdmin && <TabsTrigger value="records" className="gap-1"><BookUser className="h-3.5 w-3.5" /> Records</TabsTrigger>}
          {isAdmin && <TabsTrigger value="identity" className="gap-1"><Link2 className="h-3.5 w-3.5" /> Identity Links</TabsTrigger>}
        </TabsList>

        <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
          <TabsContent value="organisations" className="mt-4 space-y-6">
            {isAdmin && (
              <div className="space-y-2">
                <OrgProfileCard />
                <p className="text-xs text-muted-foreground">
                  The email and phone saved here are the administrator contact a stranded person sees when
                  they sign in with no projects linked — leave them blank and that person has nobody to write to.
                </p>
              </div>
            )}
            <Organisations />
            {isAdmin && <LookAlikeNamesPanel />}
          </TabsContent>
          {isAdmin && (
            <TabsContent value="people" className="mt-4 space-y-4">
              <ZeroAccessPeoplePanel />
              <TeamManagement />
            </TabsContent>
          )}

          {canSeeCircles && <TabsContent value="circles" className="mt-4"><CirclesTab /></TabsContent>}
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
