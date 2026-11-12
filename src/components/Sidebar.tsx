import { useState, useMemo, useEffect, useRef } from 'react';
import { Link, useLocation } from '@/lib/router-compat';
import { Search, ChevronRight, PanelLeftClose, PanelLeftOpen, LayoutGrid, X, FilePlus, Archive, Settings as SettingsIcon, Bell, User, History, CreditCard, UserCog, Columns3, LogOut, MessageSquare, FolderOpen, Inbox, Briefcase, FileText, Receipt, DollarSign, Contact, Factory, Truck, Palette, Package, BarChart3, Calendar, ClipboardList, Stethoscope, Sparkles, Brain, Users, Image as ImageIcon, Wrench, ShieldCheck, HeartPulse, BookOpen, ShieldAlert, Link2, Network as NetworkIcon, Database, Building2, ShoppingCart } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { useOrgRole } from '@/hooks/useOrgRole';
import { useRole } from '@/hooks/useRole';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { CaseRequest } from '@/types';
import { prefetchPatient } from '@/lib/prefetch';
import { supabase } from '@/integrations/supabase/client';
import { checkAccess, getUserAssignments } from '@/lib/access-control';
import { usePendingCaptureCount } from '@/hooks/useQuickCaptures';
import { useNavCounts } from '@/hooks/useNavCounts';
import { usePermissions } from '@/hooks/usePermissions';
import { useOrgModules } from '@/hooks/useOrgModules';
import { permModuleForNav } from '@/lib/org-modules';
import { canSee } from '@/lib/role-modules';
import { useRouteAccess } from '@/hooks/useRouteAccess';

interface SidebarProps {
  onClose?: () => void;
}

export default function Sidebar({ onClose }: SidebarProps) {
  const { isAnyOrgLead } = useOrgRole();
  const { isAdmin, isProduction, isCoordinator, isDispatch, isDesigner, isAccounts, isCustomerAgent, isSales, isStaff, isReceptionist, isDentist, isPatient, role, loading: roleLoading } = useRole();
  const { user, signOut } = useAuth();
  const { effectiveUserId, isImpersonating } = useEffectiveUser();
  const qc = useQueryClient();
  const location = useLocation();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const { data: pendingCaptureCount = 0 } = usePendingCaptureCount();
  const { messagesUnread, notificationsUnread, casesPending, inboxAllUnread, apptInboxCount, billingOpenCount, awaitingReceptionCount, lowStockCount, pendingSignupRequests, identityReviewsOpen, nextActionsCount } = useNavCounts();
  const { can, loading: permsLoading } = usePermissions();
  const { isModuleEnabled } = useOrgModules();
  const { canOpen } = useRouteAccess();
  // Nav visibility = role matrix AND tenant module enablement. Both nav and
  // route guards read the same resolver (useOrgModules), never a second config.
  const see = (m: Parameters<typeof permModuleForNav>[0]) =>
    canSee(role, m) && isModuleEnabled(permModuleForNav(m));
  // A link is only offered when the page will actually open for this role.
  // Without this, group members (e.g. Billing → Expenses) were printed from the
  // group's gate alone and dead-ended on "No access to this section".
  const openable = (to: string) => canOpen(to);
  const shown = <T extends { to: string; show?: boolean }>(links: T[]) =>
    links.filter((l) => l.show !== false && openable(l.to));
  const [isCasesExpanded, setIsCasesExpanded] = useState(false);
  const [isBillingExpanded, setIsBillingExpanded] = useState(location.pathname.startsWith('/billing'));
  const [requestsPaneOpen, setRequestsPaneOpen] = useState(false);
  const [projectsPaneOpen, setProjectsPaneOpen] = useState(false);
  const [requestSearch, setRequestSearch] = useState('');
  const [projectSearch, setProjectSearch] = useState('');
  const [expandedPatients, setExpandedPatients] = useState<Record<string, boolean>>({});
  const [expandedPhases, setExpandedPhases] = useState<Record<string, boolean>>({});

  // Lazy-load sidebar data only when the Cases section / panes are opened.
  const projectsEnabled = !!user && (projectsPaneOpen || isCasesExpanded);
  const requestsEnabled = !!user && (requestsPaneOpen || isCasesExpanded);

  const { data: patientsRaw = [] } = useQuery({
    queryKey: ['sidebar', 'patients'],
    enabled: projectsEnabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await supabase
        .from('patients')
        .select('id, patient_name, doctor_name, clinic_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id')
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(500);
      return data || [];
    },
  });

  const { data: assignments = [] } = useQuery({
    queryKey: ['sidebar', 'assignments', effectiveUserId],
    enabled: projectsEnabled && !!effectiveUserId && (!isAdmin || isImpersonating),
    staleTime: 5 * 60_000,
    queryFn: () => getUserAssignments(effectiveUserId!),
  });

  const patients = useMemo(() => {
    if (isAdmin && !isImpersonating) return patientsRaw;
    return patientsRaw.filter((p) => checkAccess(p, assignments, effectiveUserId || undefined));
  }, [patientsRaw, assignments, isAdmin, isImpersonating, effectiveUserId]);

  const patientIds = useMemo(() => patients.map((p) => p.id), [patients]);

  // Only fetch phases for patients the user has actually expanded — was previously
  // pulling phases for all (up to 500) sidebar patients on first expand. Cache key
  // uses sorted-expanded ids so reorders/additions to the patient list don't churn the cache.
  const expandedPatientIds = useMemo(
    () => Object.entries(expandedPatients).filter(([, v]) => v).map(([k]) => k).sort(),
    [expandedPatients],
  );
  const expandedPatientKey = useMemo(() => expandedPatientIds.join(','), [expandedPatientIds]);

  const { data: phases = [] } = useQuery({
    queryKey: ['sidebar', 'phases', expandedPatientKey],
    enabled: projectsEnabled && expandedPatientIds.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await supabase.from('phases').select('id, patient_id, phase_name').in('patient_id', expandedPatientIds).eq('is_deleted', false).order('phase_order').limit(500);
      return data || [];
    },
  });

  const expandedPhaseIds = useMemo(() => Object.entries(expandedPhases).filter(([, v]) => v).map(([k]) => k), [expandedPhases]);

  const { data: plans = [] } = useQuery({
    queryKey: ['sidebar', 'plans', expandedPhaseIds.join(',')],
    enabled: projectsEnabled && expandedPhaseIds.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await supabase.from('treatment_plans').select('id, phase_id, plan_name').in('phase_id', expandedPhaseIds).eq('is_deleted', false).order('sort_order').limit(500);
      return data || [];
    },
  });

  const { data: caseRequests = [] } = useQuery<CaseRequest[]>({
    queryKey: ['sidebar', 'case_requests', isAdmin ? 'all' : user?.id],
    enabled: requestsEnabled,
    staleTime: 30_000,
    queryFn: async () => {
      let q = supabase.from('case_requests').select('id, patient_name, request_type, status, user_id, created_at').eq('is_deleted', false).order('created_at', { ascending: false }).limit(200);
      if (!isAdmin && user) q = q.eq('user_id', user.id);
      const { data } = await q;
      return (data || []) as unknown as CaseRequest[];
    },
  });

  // Single lightweight realtime channel for sidebar lists.
  const debounceRef = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});
  useEffect(() => {
    if (!user) return;
    const inv = (key: string) => {
      if (debounceRef.current[key]) clearTimeout(debounceRef.current[key]!);
      debounceRef.current[key] = setTimeout(() => qc.invalidateQueries({ queryKey: ['sidebar', key] }), 1000);
    };
    const ch = supabase
      .channel('sidebar-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'patients' }, () => inv('patients'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'case_requests' }, () => inv('case_requests'))
      .subscribe();
    return () => { supabase.removeChannel(ch); Object.values(debounceRef.current).forEach((t) => t && clearTimeout(t)); };
  }, [user, qc]);

  const filteredProjects = useMemo(() =>
    patients.filter(p => !projectSearch || p.patient_name.toLowerCase().includes(projectSearch.toLowerCase())),
    [patients, projectSearch]
  );

  const filteredRequests = useMemo(() =>
    caseRequests.filter(r => !requestSearch || r.patient_name.toLowerCase().includes(requestSearch.toLowerCase())),
    [caseRequests, requestSearch]
  );

  const pendingCount = caseRequests.filter(r => r.status === 'pending').length;

  // Helper: role-based gate AND/OR per-user permission override.
  // Once perms loaded, an explicit module deny hides the link even if the role would show it.
  const gate = (roleAllow: boolean, mod?: Parameters<typeof can>[0], action: Parameters<typeof can>[1] = 'view') => {
    if (!roleAllow) return false;
    if (permsLoading || !mod) return roleAllow;
    return can(mod, action);
  };

  /* ------------------------------------------------------------------
   * Wave 1 — 7-section nav: Home / Projects / Schedule / Clinical /
   * Operations / Finance / People  + Admin footer.
   * Role gates unchanged; we only regrouped + relabelled for clarity.
   * ------------------------------------------------------------------ */

  // Always-visible top section
  const homeLinks = [
    { to: '/', icon: LayoutGrid, label: 'Home', show: true },
    { to: '/command', icon: Sparkles, label: 'Search & Ask', show: !isPatient },
    // Inbox badge = exactly what this page holds for me: my next actions plus
    // my captures awaiting triage. Nothing here is counted by another badge.
    { to: '/inbox', icon: Inbox, label: 'My To-Do', show: true, badge: nextActionsCount + pendingCaptureCount, badgeTone: 'warning' as const },
    { to: '/notifications', icon: Bell, label: 'Notifications', show: true, badge: notificationsUnread, badgeTone: 'destructive' as const },
    { to: '/tools', icon: Wrench, label: 'Tools', show: true },
    { to: '/profile', icon: User, label: 'My Profile', show: true },
  ];

  // Projects / case work
  const projectsLinks = [
    { to: '/dashboard', icon: Users, label: 'Projects', show: !isPatient && (isModuleEnabled('clinical') || isModuleEnabled('case_planning') || isModuleEnabled('aligner_tracking')) },
    { to: '/kanban', icon: Columns3, label: 'Status Board', show: !isPatient && gate(isAdmin || isCoordinator || isCustomerAgent || isSales, 'kanban') },
    { to: '/submitted-cases', icon: Inbox, label: 'Case Requests', show: !isPatient && (isAdmin || isCoordinator || isCustomerAgent || isSales), badge: casesPending, badgeTone: 'warning' as const },
    ...(patients[0] ? [{ to: `/case/${patients[0].id}`, icon: Stethoscope, label: 'Project Timeline', show: true }] : []),
    { to: '/network', icon: NetworkIcon, label: 'Connections Map', show: !isPatient },
    { to: '/assets', icon: FolderOpen, label: 'All Files', show: !isPatient && gate(see('assets'), 'assets') },
  ];

  // Schedule
  const scheduleLinks = [
    { to: '/appointments', icon: Calendar, label: 'Appointments', show: !isPatient && gate(isAdmin || isCoordinator || isReceptionist || isDentist, 'appointments'), badge: apptInboxCount, badgeTone: 'warning' as const },
  ];

  // Clinical
  const clinicalLinks: Array<{ to: string; icon: any; label: string; show: boolean }> = [
    // Consent Forms intentionally removed from the primary sidebar — the
    // Catalogue (/admin/catalog?tab=consent) is now the canonical CRUD
    // surface; cmd-K + the per-patient Generate dialog keep the page reachable.
  ];

  // Operations
  const operationsLinks = [
    { to: '/production', icon: Factory, label: 'Production Board', show: gate(isAdmin || isProduction || isCoordinator || isDesigner, 'production') },
    { to: '/dispatch', icon: Truck, label: 'Dispatch', show: gate(isAdmin || isDispatch || isCoordinator, 'dispatch') },
    { to: '/inventory', icon: Package, label: 'Inventory', show: gate(true, 'inventory'), badge: lowStockCount, badgeTone: 'destructive' as const },
    { to: '/analytics/vendors', icon: BarChart3, label: 'Vendor Reports', show: see('vendor-performance') },
  ];

  // Finance (Billing has its own expandable below this list)
  // — kept empty intentionally; expandable Billing block renders standalone.

  // People / communications
  const peopleLinks = [
    { to: '/messages', icon: MessageSquare, label: 'Messages', show: gate(true, 'communications'), badge: messagesUnread, badgeTone: 'destructive' as const },
  // "Vendors" is a deep link into CRM Hub with the vendor chip preselected —
  // vendor entities live in CRM, so this keeps them discoverable in nav.
  { to: '/crm?kind=vendor', icon: Truck, label: 'Vendors', show: !isPatient && gate(isAdmin || isSales || isCustomerAgent || isCoordinator, 'crm') },
  { to: '/crm', icon: Contact, label: 'Contacts', show: !isPatient && gate(isAdmin || isSales || isCustomerAgent || isCoordinator, 'crm') },
  ];

  // Admin links grouped into sub-sections to reduce clutter. Routes & permissions
  // unchanged — purely a visual reorganisation.
  const adminGroups: Array<{ label: string; links: Array<{ to: string; icon: any; label: string; show: boolean; badge?: number; badgeTone?: 'destructive'|'warning'|'info' }> }> = [
    { label: 'Setup', links: [
      // One surface for the whole setup path: Organisation → owner → people →
      // access → records. An organisation owner/admin reaches their OWN
      // organisation here on an ordinary global role; every tab scopes itself.
      // Team, Organisations, Roles, Settings and Identity Links keep their own
      // routes as deep links, so existing bookmarks still work.
      { to: '/workspace-setup', icon: Building2, label: 'Organisations & Team', show: isAdmin || isAnyOrgLead },
      // Settings was reachable only through the More menu, which hid feature
      // switches and currency defaults from administrators looking for them.
      { to: '/settings', icon: SettingsIcon, label: 'Settings', show: isAdmin },
      { to: '/admin/signup-requests', icon: UserCog, label: 'Sign-up Requests', show: isAdmin, badge: pendingSignupRequests, badgeTone: 'warning' as const },
      { to: '/admin/identity', icon: Link2, label: 'Unmatched Names', show: isAdmin, badge: identityReviewsOpen, badgeTone: 'warning' as const },
      { to: '/inbox?view=all', icon: Inbox, label: "Everyone's To-Do", show: isAdmin, badge: inboxAllUnread, badgeTone: 'warning' as const },
    ] },
    { label: 'Price Lists & Templates', links: [
      { to: '/admin/catalog', icon: Database, label: 'Import / Export Price Lists', show: isAdmin },
      // "Presets" sidebar entry removed — Catalogue is now the single home
      // for managing every preset/inventory/consent row (Add/Edit happen in
      // a right-side sheet without leaving the page). The /preset-forms
      // route is preserved as a deep-link / fallback editor.
      { to: '/notification-settings', icon: Bell, label: 'Email & Alert Templates', show: isAdmin },
      { to: '/admin/visual-guides', icon: ImageIcon, label: 'Picture Guides', show: isAdmin },
    ] },
    { label: 'Knowledge', links: [
      // One governed library. The old ingestion page is retired — its URL now
      // redirects here so existing bookmarks still work.
      { to: '/admin/knowledge-base', icon: BookOpen, label: 'Knowledge Base', show: see('knowledge-base') && isAdmin },
      // Internal machinery: prompts, indexing health, retrieval diagnostics.
      // Deliberately NOT offered to ordinary organisation administrators.
      { to: '/admin/knowledge-ops', icon: Brain, label: 'AI Settings', show: isAdmin },
    ] },
    { label: 'Checks', links: [
      { to: '/admin/health', icon: HeartPulse, label: 'System Health', show: isAdmin },
      { to: '/admin/data-quality', icon: ShieldAlert, label: 'Data Checks', show: isAdmin },
      { to: '/admin/critical-transitions', icon: ShieldAlert, label: 'Important Status Changes', show: see('critical-transitions') },
      { to: '/audit-logs', icon: History, label: 'Activity History', show: !isPatient && gate(isAdmin || isStaff, 'audit') },
    ] },
    { label: 'Backups & Archive', links: [
      { to: '/admin/exports', icon: FolderOpen, label: 'Backup & Restore', show: isAdmin },
      { to: '/archives', icon: Archive, label: 'Archived Items', show: isAdmin },
      { to: '/admin/tools', icon: Wrench, label: 'Manage Tools', show: isAdmin },
    ] },
  ];
  const hasAnyAdmin = adminGroups.some(g => g.links.some(l => l.show));

  if (isCollapsed) {
    return (
      <div className="w-12 border-r bg-background h-screen flex-col items-center py-4 hidden md:flex">
        <Button variant="ghost" size="icon" onClick={() => setIsCollapsed(false)} title="Show menu" aria-label="Show menu">
          <PanelLeftOpen className="h-5 w-5 text-muted-foreground" />
        </Button>
      </div>
    );
  }

  const renderNavLink = (link: { to: string; icon: any; label: string; badge?: number; badgeTone?: 'destructive' | 'warning' | 'info' }) => {
    const isActive = link.to === '/' ? location.pathname === '/' : location.pathname.startsWith(link.to);
    const toneClass =
      link.badgeTone === 'warning' ? 'bg-warning text-warning-foreground' :
      link.badgeTone === 'info' ? 'bg-info text-info-foreground' :
      'bg-destructive text-destructive-foreground';
    return (
      <Link key={link.to} to={link.to} onClick={onClose}
        className={`flex items-center gap-2 p-2 rounded-md text-sm font-medium transition-colors ${isActive ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'}`}>
        <link.icon className={`h-4 w-4 ${isActive ? 'text-accent-foreground' : 'text-primary'}`} />
        <span className="flex-1">{link.label}</span>
        {link.badge && link.badge > 0 ? (
          <span className={`inline-flex items-center justify-center h-4 min-w-4 px-1.5 rounded-full text-[10px] font-semibold ${toneClass}`}>
            {link.badge > 99 ? '99+' : link.badge}
          </span>
        ) : null}
      </Link>
    );
  };

  return (
    <>
      <div className="w-64 border-r bg-background h-screen flex flex-col">
        <div className="p-3 border-b space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm">Menu</span>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" className="h-6 w-6 hidden md:flex" onClick={() => setIsCollapsed(true)} title="Hide menu" aria-label="Hide menu">
                <PanelLeftClose className="h-4 w-4 text-muted-foreground" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 md:hidden" onClick={onClose}>
                <X className="h-4 w-4 text-muted-foreground" />
              </Button>
            </div>
          </div>
        </div>

        <ScrollArea className="flex-1">
          <div className="p-3 space-y-1">
            {/* Avoid flashing a half-populated nav while role / perms bootstrap.
                Show stable skeleton rows; once role loads, links render in one paint. */}
            {/* Hold the nav skeleton until both role AND permissions have hydrated.
                Previously only `!role` blocked the render, so on a fast role load
                but slow permissions load the sidebar painted with `canSee()` /
                `can()` returning false for everything — producing the empty-nav
                bug super-admins reported on first login. */}
            {roleLoading || permsLoading || !role ? (
              <div className="space-y-2 px-2 py-1.5" aria-label="Loading navigation">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-7 rounded bg-muted/40 animate-pulse" />
                ))}
              </div>
            ) : (
              <>
            {/* HOME group — always rendered, no section label */}
            {shown(homeLinks).map(renderNavLink)}

            {/* PROJECTS */}
            {shown(projectsLinks).length > 0 && (
              <div className="pt-2 mt-2 border-t">
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 text-muted-foreground">Projects</span>
                <div className="mt-1 space-y-0.5">
                  {shown(projectsLinks).map(renderNavLink)}
                </div>
              </div>
            )}

            {/* SCHEDULE */}
            {shown(scheduleLinks).length > 0 && (
              <div className="pt-2 mt-2 border-t">
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 text-muted-foreground">Schedule</span>
                <div className="mt-1 space-y-0.5">
                  {shown(scheduleLinks).map(renderNavLink)}
                </div>
              </div>
            )}

            {/* CLINICAL */}
            {shown(clinicalLinks).length > 0 && (
              <div className="pt-2 mt-2 border-t" style={{ borderColor: 'hsl(var(--mod-clinical) / 0.25)' }}>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2" style={{ color: 'hsl(var(--mod-clinical))' }}>Clinical</span>
                <div className="mt-1 space-y-0.5">
                  {shown(clinicalLinks).map(renderNavLink)}
                </div>
              </div>
            )}

            {/* OPERATIONS */}
            {shown(operationsLinks).length > 0 && (
              <div className="pt-2 mt-2 border-t" style={{ borderColor: 'hsl(var(--mod-production) / 0.25)' }}>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2" style={{ color: 'hsl(var(--mod-production))' }}>Operations</span>
                <div className="mt-1 space-y-0.5">
                  {shown(operationsLinks).map(renderNavLink)}
                </div>
              </div>
            )}

            {/* PEOPLE */}
            {shown(peopleLinks).length > 0 && (
              <div className="pt-2 mt-2 border-t">
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 text-muted-foreground">People</span>
                <div className="mt-1 space-y-0.5">
                  {shown(peopleLinks).map(renderNavLink)}
                </div>
              </div>
            )}

            {/* Shop — buying side of the storefront; open to partner roles too */}
            {see('shop') && (openable('/shop') || openable('/my-orders')) && (
              <div className="pt-1 space-y-0.5">
                {openable('/shop') && renderNavLink({ to: '/shop', icon: ShoppingCart, label: 'Shop' })}
                {openable('/my-orders') && renderNavLink({ to: '/my-orders', icon: Receipt, label: 'My orders' })}
              </div>
            )}

            {/* Billing expandable section — only for roles that can see invoicing */}
            {see('billing') && [
              '/billing', '/billing/expenses', '/billing/receipts', '/billing/estimates',
              '/storefront', '/finance', '/finance/ledger', '/finance/rate-cards',
            ].some(openable) && (
            <div className="pt-1">
              <button
                onClick={() => setIsBillingExpanded(!isBillingExpanded)}
                className={`flex items-center justify-between w-full p-2 rounded-md text-sm font-medium transition-colors hover:bg-muted ${isBillingExpanded ? 'bg-accent/50 text-accent-foreground' : ''}`}
              >
                <span className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4" style={{ color: 'hsl(var(--mod-billing))' }} />
                  Billing
                </span>
                <span className="flex items-center gap-1">
                  {billingOpenCount > 0 && (
                    <Badge variant="destructive" className="h-5 px-1.5 text-[10px]" title="Invoices not fully paid yet">
                      {billingOpenCount > 99 ? '99+' : billingOpenCount}
                    </Badge>
                  )}
                  <ChevronRight className={`h-3 w-3 transition-transform ${isBillingExpanded ? 'rotate-90' : ''}`} />
                </span>
              </button>
              {isBillingExpanded && (
                <div className="ml-2 mt-1 space-y-0.5 border-l pl-3" style={{ borderColor: 'hsl(var(--mod-billing) / 0.3)' }}>
                  {openable('/billing') && renderNavLink({ to: '/billing', icon: FileText, label: 'Invoices' })}
                  {openable('/billing') && awaitingReceptionCount > 0 && renderNavLink({ to: '/billing?awaiting=1', icon: FileText, label: `Waiting at reception (${awaitingReceptionCount})` })}
                  {openable('/billing/expenses') && renderNavLink({ to: '/billing/expenses', icon: DollarSign, label: 'Expenses' })}
                  {openable('/billing/receipts') && renderNavLink({ to: '/billing/receipts', icon: Receipt, label: 'Receipts' })}
                  {see('estimates') && openable('/billing/estimates') && renderNavLink({ to: '/billing/estimates', icon: FilePlus, label: 'Estimates' })}
                  {see('storefront') && openable('/storefront') && renderNavLink({ to: '/storefront', icon: Package, label: 'Shop Products' })}
                  {(isAdmin || isAccounts || isCoordinator) && openable('/finance') && renderNavLink({ to: '/finance', icon: BarChart3, label: 'Finance Overview' })}
                  {(isAdmin || isAccounts) && openable('/finance/ledger') && renderNavLink({ to: '/finance/ledger', icon: BarChart3, label: 'Earnings & Shares' })}
                  {(isAdmin || isAccounts) && openable('/finance/rate-cards') && renderNavLink({ to: '/finance/rate-cards', icon: BarChart3, label: 'Share Rates & Terms' })}
                </div>
              )}
            </div>
            )}

            {/* Cases & Projects Mega-Button */}
            {(openable('/case-submission') || openable('/submitted-cases') || openable('/dashboard')) && <div className="pt-2">
              <button
                onClick={() => setIsCasesExpanded(!isCasesExpanded)}
                className={`flex items-center justify-between w-full p-2 rounded-md text-sm font-semibold transition-colors hover:bg-muted ${isCasesExpanded ? 'bg-accent/50 text-accent-foreground' : ''}`}
              >
                <span className="flex items-center gap-2">
                  <Briefcase className="h-4 w-4 text-primary" />
                  Cases & Projects
                </span>
                <div className="flex items-center gap-1">
                  {pendingCount > 0 && (
                    <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">{pendingCount}</Badge>
                  )}
                  <ChevronRight className={`h-3 w-3 transition-transform ${isCasesExpanded ? 'rotate-90' : ''}`} />
                </div>
              </button>

              {isCasesExpanded && (
                <div className="ml-2 mt-1 space-y-0.5 border-l border-border/50 pl-3">
                  {/* New Case Request */}
                  {openable('/case-submission') && <Link to="/case-submission" onClick={onClose}
                    className="flex items-center gap-2 p-2 rounded-md text-sm hover:bg-muted text-primary font-medium">
                    <FilePlus className="h-4 w-4" /> Send a New Case
                  </Link>}

                  {/* Case Requests - label navigates, icon opens pane */}
                  {openable('/submitted-cases') && <div className="flex items-center justify-between w-full p-2 rounded-md text-sm hover:bg-muted">
                    <Link to="/submitted-cases" onClick={onClose} className="flex items-center gap-2 flex-1 min-w-0">
                      <Inbox className="h-4 w-4 text-muted-foreground" /> Case Requests
                    </Link>
                    <button onClick={(e) => { e.stopPropagation(); setRequestsPaneOpen(true); }}>
                      <Badge variant="outline" className="text-[10px] h-5 cursor-pointer hover:bg-muted">{caseRequests.length}</Badge>
                    </button>
                  </div>}

                  {/* Projects - label navigates to dashboard (grid/list view); side icon opens quick-jump pane */}
                  {openable('/dashboard') && <div className="flex items-center justify-between w-full p-2 rounded-md text-sm hover:bg-muted">
                    <Link
                      to="/dashboard"
                      onClick={() => onClose?.()}
                      className="flex items-center gap-2 flex-1 min-w-0 text-left"
                    >
                      <FolderOpen className="h-4 w-4 text-muted-foreground" /> Projects
                    </Link>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setProjectsPaneOpen(true); }}
                      title="Quick list of projects"
                      className="p-1 rounded hover:bg-muted/70"
                    >
                      <LayoutGrid className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                    <Link
                      to="/dashboard"
                      onClick={() => onClose?.()}
                      className="ml-1"
                    >
                      <Badge variant="outline" className="text-[10px] h-5 cursor-pointer hover:bg-muted">{patients.length}</Badge>
                    </Link>
                  </div>}
                </div>
              )}
            </div>}

            {/* Admin Links — grouped */}
            {hasAnyAdmin && (
              <div className="pt-2 mt-2 border-t" style={{ borderColor: 'hsl(var(--mod-admin) / 0.25)' }}>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2" style={{ color: 'hsl(var(--mod-admin))' }}>Admin</span>
                <div className="mt-1 space-y-2">
                  {adminGroups.map(group => {
                    const visible = shown(group.links);
                    if (visible.length === 0) return null;
                    return (
                      <div key={group.label} className="space-y-0.5">
                        <div className="px-2 pt-1 text-[9px] uppercase tracking-wider text-muted-foreground/70">{group.label}</div>
                        {visible.map(renderNavLink)}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Sign Out */}
            <button onClick={() => { onClose?.(); signOut(); }}
              className="flex items-center gap-2 p-2 rounded-md text-sm font-medium transition-colors hover:bg-muted text-destructive w-full text-left mt-2">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
              </>
            )}
          </div>
        </ScrollArea>
      </div>

      {/* Case Requests Slide-Out Pane */}
      <Sheet open={requestsPaneOpen} onOpenChange={setRequestsPaneOpen}>
        <SheetContent side="left" className="w-80 p-0">
          <SheetHeader className="p-4 pb-2">
            <SheetTitle className="text-sm">Case Requests</SheetTitle>
          </SheetHeader>
          <div className="px-4 pb-2">
            <div className="relative">
              <Search className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
              <Input placeholder="Search requests..." className="pl-7 h-7 text-xs" value={requestSearch} onChange={e => setRequestSearch(e.target.value)} />
            </div>
          </div>
          <ScrollArea className="h-[calc(100vh-120px)]">
            <div className="px-4 space-y-1">
              {filteredRequests.length === 0 && <p className="text-xs text-muted-foreground text-center py-6">No requests found</p>}
              {filteredRequests.map(req => (
                <Link key={req.id} to={`/case-submission/${req.id}`}
                  onClick={() => { setRequestsPaneOpen(false); onClose?.(); }}
                  className="flex items-center gap-2 p-2 rounded-md hover:bg-muted text-xs">
                  <div className={`w-2 h-2 rounded-full shrink-0 ${
                    req.status === 'pending' ? 'bg-warning' :
                    req.status === 'accepted' ? 'bg-success' :
                    req.status === 'completed' ? 'bg-primary' :
                    req.status === 'in_progress' ? 'bg-info' :
                    'bg-muted-foreground'
                  }`} />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{req.patient_name}</p>
                    <p className="text-[10px] text-muted-foreground">{req.request_type}</p>
                  </div>
                  <span className="text-[9px] text-muted-foreground shrink-0 capitalize">{String(req.status || '').replace(/_/g, ' ')}</span>
                </Link>
              ))}
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>

      {/* Projects Slide-Out Pane */}
      <Sheet open={projectsPaneOpen} onOpenChange={setProjectsPaneOpen}>
        <SheetContent side="left" className="w-80 p-0">
          <SheetHeader className="p-4 pb-2">
            <SheetTitle className="text-sm">Projects</SheetTitle>
          </SheetHeader>
          <div className="px-4 pb-2">
            <div className="relative">
              <Search className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
              <Input placeholder="Search projects..." className="pl-7 h-7 text-xs" value={projectSearch} onChange={e => setProjectSearch(e.target.value)} />
            </div>
          </div>
          <ScrollArea className="h-[calc(100vh-120px)]">
            <div className="px-4 space-y-0.5">
              {filteredProjects.length === 0 && <p className="text-xs text-muted-foreground text-center py-6">No projects found</p>}
              {filteredProjects.map(p => {
                const patientPhases = phases.filter(ph => ph.patient_id === p.id);
                return (
                  <div key={p.id}>
                    <div className="flex items-center gap-1">
                      {patientPhases.length > 0 && (
                        <Button variant="ghost" size="icon" className="h-5 w-5 shrink-0" onClick={e => { e.preventDefault(); setExpandedPatients(prev => ({ ...prev, [p.id]: !prev[p.id] })); }}>
                          <ChevronRight className={`h-3 w-3 transition-transform ${expandedPatients[p.id] ? 'rotate-90' : ''}`} />
                        </Button>
                      )}
                      <Link
                        to={`/patient/${p.id}`}
                        onClick={() => { setProjectsPaneOpen(false); onClose?.(); }}
                        onMouseEnter={() => prefetchPatient(p.id)}
                        onFocus={() => prefetchPatient(p.id)}
                        className="flex-1 truncate text-xs p-1.5 rounded hover:bg-muted font-medium">{p.patient_name}</Link>
                    </div>
                    {expandedPatients[p.id] && patientPhases.map(ph => {
                      const phasePlans = plans.filter(pl => pl.phase_id === ph.id);
                      return (
                        <div key={ph.id} className="ml-6">
                          <div className="flex items-center gap-1">
                            {phasePlans.length > 0 && (
                              <Button variant="ghost" size="icon" className="h-4 w-4 shrink-0" onClick={e => { e.preventDefault(); setExpandedPhases(prev => ({ ...prev, [ph.id]: !prev[ph.id] })); }}>
                                <ChevronRight className={`h-2 w-2 transition-transform ${expandedPhases[ph.id] ? 'rotate-90' : ''}`} />
                              </Button>
                            )}
                            <span className="text-[10px] text-muted-foreground truncate p-1">{ph.phase_name}</span>
                          </div>
                          {expandedPhases[ph.id] && phasePlans.map(pl => (
                            <Link key={pl.id} to={`/plan/${pl.id}`} onClick={() => { setProjectsPaneOpen(false); onClose?.(); }}
                              className="ml-4 block text-[10px] text-muted-foreground p-1 rounded hover:bg-muted truncate">
                              {pl.plan_name}
                            </Link>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>
    </>
  );
}
