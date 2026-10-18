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
import { Building2, Users, ShieldCheck, BookUser, Link2, CircleDot, ChevronRight } from 'lucide-react';
import { useRole } from '@/hooks/useRole';
import { useOrgRole } from '@/hooks/useOrgRole';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import OrgProfileCard from '@/components/admin/OrgProfileCard';
import ZeroAccessPeoplePanel from '@/components/workspace/ZeroAccessPeoplePanel';
import OrgMappingOverview from '@/components/workspace/OrgMappingOverview';
import LookAlikeNamesPanel from '@/components/workspace/LookAlikeNamesPanel';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CollapsibleSection } from '@/components/ui/collapsible-section';


const Organisations = lazy(() => import('@/pages/Organisations'));
const TeamManagement = lazy(() => import('@/pages/TeamManagement'));
const CirclesTab = lazy(() => import('@/components/circles/CirclesTab'));

type TabKey = 'organisations' | 'pricing' | 'people' | 'advanced';

export default function WorkspaceSetup() {
  useDocumentTitle('Workspace Setup');
  const { isAdmin } = useRole();
  const { memberships } = useOrgRole();
  // Circles are managed by platform admins and by owner/admin/manager of an
  // organisation. Everyone else never sees the tab; the database refuses them
  // regardless.
  const canSeeAdvanced =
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

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="organisations" className="gap-1"><Building2 className="h-3.5 w-3.5" /> Organisations</TabsTrigger>
          {isAdmin && <TabsTrigger value="pricing" className="gap-1"><BookUser className="h-3.5 w-3.5" /> Pricing & mapping</TabsTrigger>}
          {isAdmin && <TabsTrigger value="people" className="gap-1"><Users className="h-3.5 w-3.5" /> People</TabsTrigger>}
          {canSeeAdvanced && <TabsTrigger value="advanced" className="gap-1"><ShieldCheck className="h-3.5 w-3.5" /> Advanced</TabsTrigger>}
        </TabsList>

        <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
          <TabsContent value="organisations" className="mt-4 space-y-6">
            <Organisations embedded />
            {isAdmin && (
              <CollapsibleSection
                label="Platform letterhead and support contact"
                count={null}
                summary="Not an organisation — print defaults and the help contact"
                defaultOpen={false}
                storageKey="workspace-org-profile"
              >
                <div className="space-y-2 pt-2">
                  <p className="text-xs text-muted-foreground">
                    This is not where an organisation is created and it does not decide who issues a bill. Bills take
                    the issuer from the selling organisation's own Finance → Billing details. Bank details and terms
                    here print on estimates and consent forms; the email and phone are the contact shown to a person
                    who signs in with no projects linked.
                  </p>
                  <OrgProfileCard />
                </div>
              </CollapsibleSection>
            )}
            {isAdmin && <LookAlikeNamesPanel />}
          </TabsContent>
          {isAdmin && (
            <TabsContent value="pricing" className="mt-4"><OrgMappingOverview /></TabsContent>
          )}
          {isAdmin && (
            <TabsContent value="people" className="mt-4 space-y-4">
              <ZeroAccessPeoplePanel />
              <TeamManagement embedded />
            </TabsContent>
          )}

          {canSeeAdvanced && (
            <TabsContent value="advanced" className="mt-4 space-y-5">
              <p className="text-sm text-muted-foreground">Specialist controls stay here without interrupting the everyday organisation → person → access path.</p>
              <div className="grid gap-3 md:grid-cols-2">
                {isAdmin && <AdvancedLink icon={ShieldCheck} title="Roles and permissions" description="Set role defaults, compare the matrix, or adjust one person's exceptions." to="/admin/roles" />}
                {isAdmin && <AdvancedLink icon={BookUser} title="Records catalogue" description="Manage clinic, lab, company, doctor and vendor records across the platform." to="/settings" />}
                {isAdmin && <AdvancedLink icon={Link2} title="Identity links" description="Review and repair links between organisations, records and historical work." to="/admin/identity" />}
                {isAdmin && <AdvancedLink icon={ShieldCheck} title="Permissions matrix" description="Compare every role and permission side by side." to="/admin/permissions-matrix" />}
              </div>
              <CollapsibleSection label="Circles" count={null} summary="Membership, shared resources and projects" defaultOpen={false} storageKey="workspace-advanced-circles">
                <div className="pt-2"><CirclesTab /></div>
              </CollapsibleSection>
            </TabsContent>
          )}
        </Suspense>
      </Tabs>
    </div>
  );
}

function AdvancedLink({ icon: Icon, title, description, to }: { icon: typeof CircleDot; title: string; description: string; to: string }) {
  return (
    <Card>
      <CardContent className="flex items-start gap-3 p-4">
        <Icon className="mt-0.5 h-5 w-5 text-muted-foreground" />
        <div className="min-w-0 flex-1"><div className="font-medium">{title}</div><p className="mt-1 text-sm text-muted-foreground">{description}</p></div>
        <Button asChild variant="ghost" size="icon" aria-label={`Open ${title}`}><Link to={to}><ChevronRight className="h-4 w-4" /></Link></Button>
      </CardContent>
    </Card>
  );
}
