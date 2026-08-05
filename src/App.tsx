import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { ThemeProvider } from "@/hooks/useTheme";
import { AuthProvider } from "@/hooks/useAuth";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { RelationalNavProvider } from "@/hooks/useRelationalNav";
import { ImpersonationProvider } from "@/hooks/useImpersonation";
import { AuthBootstrapProvider } from "@/hooks/useAuthBootstrap";
import { PermissionsProvider } from "@/hooks/usePermissions";
import { FabRegistryProvider } from "@/hooks/useFabRegistry";
import { NotificationsProvider } from "@/hooks/useNotifications";
import { useRootAdminBoot } from "@/hooks/useRootAdminBoot";
import RelationalPreviewDrawer from "@/components/RelationalPreviewDrawer";
import ScrollToTop from "@/components/ScrollToTop";
import ImpersonationBanner from "@/components/ImpersonationBanner";
import ConnectionPill from "@/components/ConnectionPill";
import ShortcutsOverlay from "@/components/ShortcutsOverlay";
import RecentlyViewedStrip from "@/components/RecentlyViewedStrip";
import FloatingDock from "@/components/FloatingDock";

import ProtectedRoute from "@/components/ProtectedRoute";
import SessionGuard from "@/components/SessionGuard";
import Layout from "@/components/Layout";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import NotFound from "./pages/NotFound";
import { Suspense } from "react";
import { lazy } from "@/lib/lazy-retry";

// Lazy-loaded pages for code splitting
const RoleHome = lazy(() => import("./pages/RoleHome"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Unsubscribe = lazy(() => import("./pages/Unsubscribe"));
const EmailUnsubscribe = lazy(() => import("./pages/EmailUnsubscribe"));
const Install = lazy(() => import("./pages/Install"));
const PatientPortalPublic = lazy(() => import("./pages/PatientPortalPublic"));
const PublicBooking = lazy(() => import("./pages/PublicBooking"));
const PublicBookV2 = lazy(() => import("./pages/PublicBookV2"));
const SnapCapture = lazy(() => import("./pages/SnapCapture"));
const PatientDetail = lazy(() => import("./pages/PatientDetail"));
const PlanEditor = lazy(() => import("./pages/PlanEditor"));
const ReportView = lazy(() => import("./pages/ReportView"));
const JourneyView = lazy(() => import("./pages/JourneyView"));
const TeamManagement = lazy(() => import("./pages/TeamManagement"));
const AdminActivate = lazy(() => import("./pages/AdminActivate"));
const Settings = lazy(() => import("./pages/Settings"));
const GlobalKanban = lazy(() => import("./pages/GlobalKanban"));
const PatientLedger = lazy(() => import("./pages/PatientLedger"));
const AuditLogs = lazy(() => import("./pages/AuditLogs"));
const CaseSubmission = lazy(() => import("./pages/CaseSubmission"));
const SubmittedCases = lazy(() => import("./pages/SubmittedCases"));
const AdminArchives = lazy(() => import("./pages/AdminArchives"));
const AdminSignupRequests = lazy(() => import("./pages/AdminSignupRequests"));
const AdminShareAudit = lazy(() => import("./pages/AdminShareAudit"));
const AdminExports = lazy(() => import("./pages/AdminExports"));
const Profile = lazy(() => import("./pages/Profile"));
const Billing = lazy(() => import("./pages/Billing"));
const BillingList = lazy(() => import("./pages/BillingList"));
const PresetForms = lazy(() => import("./pages/PresetForms"));
const NotificationSettings = lazy(() => import("./pages/NotificationSettings"));
const Notifications = lazy(() => import("./pages/Notifications"));
const WorkOrderDetail = lazy(() => import("./pages/WorkOrderDetail"));
const Messages = lazy(() => import("./pages/Messages"));
const GlobalAssets = lazy(() => import("./pages/GlobalAssets"));
const ExpensesList = lazy(() => import("./pages/ExpensesList"));
const ReceiptsList = lazy(() => import("./pages/ReceiptsList"));
const CRMHub = lazy(() => import("./pages/CRMHub"));
const ProductionDashboard = lazy(() => import("./pages/ProductionDashboard"));
const Storefront = lazy(() => import("./pages/Storefront"));
const EstimateBuilder = lazy(() => import("./pages/EstimateBuilder"));
const EstimatesList = lazy(() => import("./pages/EstimatesList"));
const PublicEstimate = lazy(() => import("./pages/PublicEstimate"));

const ProductionJobEntry = lazy(() => import("./pages/ProductionJobEntry"));
const DispatchDashboard = lazy(() => import("./pages/DispatchDashboard"));
const Inventory = lazy(() => import("./pages/Inventory"));
const FinancialDashboard = lazy(() => import("./pages/FinancialDashboard"));
const AppointmentCalendar = lazy(() => import("./pages/AppointmentCalendar"));
const VisitWorkspace = lazy(() => import("./pages/VisitWorkspace"));
const ClinicalNotes = lazy(() => import("./pages/ClinicalNotes"));
const ConsentForms = lazy(() => import("./pages/ConsentForms"));
const ProcedureExecution = lazy(() => import("./pages/ProcedureExecution"));
const KioskCheckIn = lazy(() => import("./pages/KioskCheckIn"));
const CaseGraph = lazy(() => import("./pages/CaseGraph"));
const GraphIndex = lazy(() => import("./pages/GraphIndex"));
const CaseNetwork = lazy(() => import("./pages/CaseNetwork"));
const GlobalNetwork = lazy(() => import("./pages/GlobalNetwork"));
// CommandCenter, DoctorDashboard, ClientDashboard, UserDashboard
// are no longer routed from App.tsx — RoleHome (/home) lazy-loads the right
// one per role. Dashboard stays routed at /dashboard because it is the canonical
// Projects grid/list workspace.
const Dashboard = lazy(() => import("./pages/Dashboard"));
const CommandHub = lazy(() => import("./pages/CommandHub"));
const AgentIngest = lazy(() => import("./pages/AgentIngest"));
const AlignerConfirm = lazy(() => import("./pages/AlignerConfirm"));
const Analytics = lazy(() => import("./pages/Analytics"));
const VendorPerformance = lazy(() => import("./pages/VendorPerformance"));
const Inbox = lazy(() => import("./pages/Inbox"));
// /inbox/all and /inbox/next now redirect to the unified tabbed shell.
const GlobalSearch = lazy(() => import("./pages/GlobalSearch"));
const AdminVisualGuides = lazy(() => import("./pages/AdminVisualGuides"));
const ToolsLibrary = lazy(() => import("./pages/ToolsLibrary"));
const Tools = lazy(() => import("./pages/Tools"));
const ToolViewer = lazy(() => import("./pages/ToolViewer"));
const AdminAutomation = lazy(() => import("./pages/AdminAutomation"));
const AdminHealth = lazy(() => import("./pages/AdminHealth"));
const AdminAIUsage = lazy(() => import("./pages/AdminAIUsage"));
const AdminDataQuality = lazy(() => import("./pages/AdminDataQuality"));
const AdminPermissionsMatrix = lazy(() => import("./pages/AdminPermissionsMatrix"));
const AdminRolePermissions = lazy(() => import("./pages/AdminRolePermissions"));
const AdminKnowledgeBase = lazy(() => import("./pages/AdminKnowledgeBase"));
const AdminCriticalTransitions = lazy(() => import("./pages/AdminCriticalTransitions"));
const AdminCatalogIO = lazy(() => import("./pages/AdminCatalogIO"));
const PublicConsentVerify = lazy(() => import("./pages/PublicConsentVerify"));

// Single shared QueryClient with sensible defaults: dedupe identical requests,
// keep data fresh for 30s, retain in cache for 5 min, no aggressive refetching.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const PageLoader = () => (
  <div className="min-h-screen flex bg-background">
    {/* Sidebar skeleton (hidden on mobile) */}
    <div className="hidden md:flex flex-col w-64 border-r bg-card p-4 gap-4">
      <div className="h-8 w-32 rounded bg-muted animate-pulse" />
      <div className="space-y-2 mt-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-8 rounded bg-muted animate-pulse" style={{ width: `${70 + Math.random() * 30}%` }} />
        ))}
      </div>
    </div>
    {/* Content skeleton */}
    <div className="flex-1 p-6 space-y-4">
      <div className="h-8 w-48 rounded bg-muted animate-pulse" />
      <div className="h-4 w-72 rounded bg-muted animate-pulse" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-32 rounded-lg bg-muted animate-pulse" />
        ))}
      </div>
    </div>
  </div>
);

const RootAdminBoot = () => {
  useRootAdminBoot();
  return null;
};

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <ImpersonationProvider>
            <AuthBootstrapProvider>
            <PermissionsProvider>
            <NotificationsProvider>
            <RootAdminBoot />
            <RelationalNavProvider>
            <FabRegistryProvider>
              <TooltipProvider>
                <Toaster />
                <Sonner />
                <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                <SessionGuard>
                  <ScrollToTop />
                  <ImpersonationBanner />
                  <RelationalPreviewDrawer />
                  <ConnectionPill />
                  <ShortcutsOverlay />
                  {/* RecentlyViewedStrip moved into <Layout> so it scrolls with the page
                      and never overlaps fixed-position chrome (TabBar / FloatingDock). */}
                  <FloatingDock />
                  <Suspense fallback={<PageLoader />}>
                  <Routes>
                    <Route path="/auth" element={<Auth />} />
                    <Route path="/reset-password" element={<ResetPassword />} />
                    <Route path="/unsubscribe" element={<Unsubscribe />} />
                    <Route path="/email-unsubscribe" element={<EmailUnsubscribe />} />
                    <Route path="/admin-activate" element={<AdminActivate />} />
                    <Route path="/aligner-confirm" element={<AlignerConfirm />} />
                    <Route path="/install" element={<Install />} />
                    <Route path="/p/:token" element={<PatientPortalPublic />} />
                    <Route path="/book/:token" element={<PublicBooking />} />
                    <Route path="/b/:token" element={<PublicBookV2 />} />
                    <Route path="/snap/:token" element={<SnapCapture />} />
                    <Route path="/estimate/:token" element={<PublicEstimate />} />
                    <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
                      <Route index element={<Index />} />
                      <Route path="home" element={<ProtectedRoute><RoleHome /></ProtectedRoute>} />
                      <Route path="patient/:id" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user']}>
                          <PatientDetail />
                        </ProtectedRoute>
                      } />
                      <Route path="case/:patientId" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user']}>
                          <CaseGraph />
                        </ProtectedRoute>
                      } />
                      <Route path="plan/:id" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor']} moduleAccess={{ coordinator: 'read', doctor: 'read' }}>
                          <PlanEditor />
                        </ProtectedRoute>
                      } />
                      <Route path="team" element={<ProtectedRoute requirePermission={{ module: 'settings', action: 'administer' }}><TeamManagement /></ProtectedRoute>} />
                      <Route path="kanban" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'coordinator', 'customer_agent', 'sales', 'doctor', 'receptionist', 'accounts']}
                        >
                          <PatientLedger />
                        </ProtectedRoute>
                      } />
                      <Route path="kanban/board" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'coordinator', 'customer_agent', 'sales']}
                          moduleAccess={{ customer_agent: 'read', sales: 'read' }}
                        >
                          <GlobalKanban />
                        </ProtectedRoute>
                      } />
                      <Route path="audit-logs" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'coordinator', 'production', 'designer', 'dispatch', 'accounts', 'customer_agent']}
                          moduleAccess={{
                            coordinator: 'domain', production: 'domain', designer: 'domain',
                            dispatch: 'domain', accounts: 'domain', customer_agent: 'domain',
                          }}
                        >
                          <AuditLogs />
                        </ProtectedRoute>
                      } />
                      <Route path="settings" element={<ProtectedRoute requireAdmin><Settings /></ProtectedRoute>} />
                      <Route path="preset-forms" element={<ProtectedRoute requireAdmin><PresetForms /></ProtectedRoute>} />
                      <Route path="case-submission" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user']}>
                          <CaseSubmission />
                        </ProtectedRoute>
                      } />
                      <Route path="case-submission/:id" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user']}>
                          <CaseSubmission />
                        </ProtectedRoute>
                      } />
                      <Route path="submitted-cases" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user']}>
                          <SubmittedCases />
                        </ProtectedRoute>
                      } />
                      <Route path="work-order/:id" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'production', 'designer', 'lab', 'clinic', 'user']}>
                          <WorkOrderDetail />
                        </ProtectedRoute>
                      } />
                      <Route path="messages" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user']}>
                          <Messages />
                        </ProtectedRoute>
                      } />
                      <Route path="assets" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'coordinator', 'production', 'designer', 'customer_agent', 'lab', 'clinic', 'doctor', 'user']}
                          moduleAccess={{
                            production: 'domain', designer: 'domain', customer_agent: 'domain',
                            lab: 'read', clinic: 'read', doctor: 'read', user: 'read',
                          }}
                        >
                          <GlobalAssets />
                        </ProtectedRoute>
                      } />
                      <Route path="archives" element={<ProtectedRoute requireAdmin><AdminArchives /></ProtectedRoute>} />
                      <Route path="admin/exports" element={<ProtectedRoute requireAdmin><AdminExports /></ProtectedRoute>} />
                      <Route path="admin/signup-requests" element={<ProtectedRoute requireAdmin><AdminSignupRequests /></ProtectedRoute>} />
                      <Route path="profile" element={<Profile />} />
                      <Route path="billing" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'accounts', 'sales', 'coordinator', 'customer_agent', 'receptionist', 'lab', 'clinic', 'doctor', 'user']}
                          moduleAccess={{
                            accounts: 'full', sales: 'read', coordinator: 'read', customer_agent: 'read', receptionist: 'read',
                            lab: 'read', clinic: 'read', doctor: 'read', user: 'read',
                          }}
                        >
                          <BillingList />
                        </ProtectedRoute>
                      } />
                      <Route path="billing/new" element={
                        <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist']} moduleAccess={{ accounts: 'full', receptionist: 'full' }}>
                          <Billing />
                        </ProtectedRoute>
                      } />
                    <Route path="billing/estimate/new" element={
                      <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist', 'sales']}>
                        <EstimateBuilder />
                      </ProtectedRoute>
                    } />
                    <Route path="billing/estimates" element={
                      <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist', 'sales']}>
                        <EstimatesList />
                      </ProtectedRoute>
                    } />
                    <Route path="billing/estimate/:estimateId" element={
                      <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist', 'sales']}>
                        <EstimateBuilder />
                      </ProtectedRoute>
                    } />
                    <Route path="storefront" element={
                      <ProtectedRoute allowedRoles={['admin', 'accounts', 'receptionist', 'sales']}>
                        <Storefront />
                      </ProtectedRoute>
                    } />
                      <Route path="billing/:invoiceId" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'accounts', 'sales', 'coordinator', 'customer_agent', 'receptionist', 'lab', 'clinic', 'doctor', 'user']}
                          moduleAccess={{
                            accounts: 'full', sales: 'read', coordinator: 'read', customer_agent: 'read', receptionist: 'read',
                            lab: 'read', clinic: 'read', doctor: 'read', user: 'read',
                          }}
                        >
                          <Billing />
                        </ProtectedRoute>
                      } />
                      <Route path="billing/expenses" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'accounts', 'coordinator']}
                          moduleAccess={{ accounts: 'full', coordinator: 'read' }}
                        >
                          <ExpensesList />
                        </ProtectedRoute>
                      } />
                      <Route path="billing/receipts" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'accounts', 'coordinator', 'lab', 'clinic', 'doctor', 'user']}
                          moduleAccess={{
                            accounts: 'full', coordinator: 'read',
                            lab: 'read', clinic: 'read', doctor: 'read', user: 'read',
                          }}
                        >
                          <ReceiptsList />
                        </ProtectedRoute>
                      } />
                      <Route path="notification-settings" element={<ProtectedRoute requireAdmin><NotificationSettings /></ProtectedRoute>} />
                      <Route path="crm" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'sales', 'customer_agent', 'coordinator']}
                          moduleAccess={{ sales: 'full', customer_agent: 'read', coordinator: 'read' }}
                        >
                          <CRMHub />
                        </ProtectedRoute>
                      } />
                      <Route path="production" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'production', 'coordinator', 'designer', 'dispatch', 'accounts', 'customer_agent']}
                          moduleAccess={{
                            production: 'full', coordinator: 'full', designer: 'domain',
                            dispatch: 'read', accounts: 'read', customer_agent: 'read',
                          }}
                        >
                          <ProductionDashboard />
                        </ProtectedRoute>
                      } />
                      <Route path="production/pipeline" element={<Navigate to="/production?view=kanban" replace />} />
                      <Route path="production/new" element={
                        <ProtectedRoute allowedRoles={['admin', 'production', 'coordinator']}>
                          <ProductionJobEntry />
                        </ProtectedRoute>
                      } />
                      <Route path="production/:id" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'production', 'coordinator', 'designer', 'dispatch', 'accounts', 'customer_agent']}
                          moduleAccess={{
                            production: 'full', coordinator: 'full', designer: 'domain',
                            dispatch: 'read', accounts: 'read', customer_agent: 'read',
                          }}
                        >
                          <ProductionJobEntry />
                        </ProtectedRoute>
                      } />
                      <Route path="production/job/:id" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'production', 'coordinator', 'designer', 'dispatch', 'accounts', 'customer_agent']}
                          moduleAccess={{
                            production: 'full', coordinator: 'full', designer: 'domain',
                            dispatch: 'read', accounts: 'read', customer_agent: 'read',
                          }}
                        >
                          <ProductionJobEntry />
                        </ProtectedRoute>
                      } />
                      <Route path="dispatch" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'dispatch', 'coordinator', 'production', 'accounts', 'customer_agent']}
                          moduleAccess={{
                            dispatch: 'full', coordinator: 'full', production: 'read',
                            accounts: 'read', customer_agent: 'read',
                          }}
                        >
                          <DispatchDashboard />
                        </ProtectedRoute>
                      } />
                      <Route path="inventory" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'production', 'coordinator', 'dispatch', 'accounts']}
                          moduleAccess={{
                            production: 'domain', coordinator: 'full',
                            dispatch: 'read', accounts: 'read',
                          }}
                        >
                          <Inventory />
                        </ProtectedRoute>
                      } />
                      <Route path="notifications" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user']}>
                          <Notifications />
                        </ProtectedRoute>
                      } />
                      <Route path="appointments" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'coordinator', 'receptionist', 'doctor']}
                          moduleAccess={{ coordinator: 'full', receptionist: 'full', doctor: 'domain' }}
                        >
                          <AppointmentCalendar />
                        </ProtectedRoute>
                      } />
                      <Route path="clinical-notes/:patientId" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'coordinator', 'doctor']}
                          moduleAccess={{ coordinator: 'read', doctor: 'full' }}
                        >
                          <ClinicalNotes />
                        </ProtectedRoute>
                      } />
                      <Route path="visit/:appointmentId" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'coordinator', 'receptionist', 'doctor']}
                          moduleAccess={{ coordinator: 'full', receptionist: 'read', doctor: 'full' }}
                        >
                          <VisitWorkspace />
                        </ProtectedRoute>
                      } />
                      <Route path="clinical-notes-legacy/:patientId" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'coordinator', 'doctor']}
                          moduleAccess={{ coordinator: 'read', doctor: 'full' }}
                        >
                          <ClinicalNotes />
                        </ProtectedRoute>
                      } />
                      <Route path="consent-forms" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'coordinator', 'receptionist', 'doctor']}
                          moduleAccess={{ coordinator: 'read', receptionist: 'read', doctor: 'full' }}
                        >
                          <ConsentForms />
                        </ProtectedRoute>
                      } />
                      <Route path="procedures/:patientId" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'coordinator', 'doctor']}
                          moduleAccess={{ coordinator: 'read', doctor: 'full' }}
                        >
                          <ProcedureExecution />
                        </ProtectedRoute>
                      } />
                      <Route path="command" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'production', 'designer', 'dispatch', 'accounts', 'receptionist', 'lab', 'clinic', 'user']}>
                          <CommandHub />
                        </ProtectedRoute>
                      } />
                      {/* Legacy /command/classic — redirect to canonical hub */}
                      <Route path="command/classic" element={<Navigate to="/command" replace />} />
                      <Route path="agent/ingest" element={<ProtectedRoute requirePermission={{ module: 'knowledge', action: 'administer' }}><AgentIngest /></ProtectedRoute>} />
                      {/* Relational graph — hub destination */}
                      <Route path="graph" element={<ProtectedRoute><GraphIndex /></ProtectedRoute>} />
                      <Route path="graph/:patientId" element={<ProtectedRoute><CaseGraph /></ProtectedRoute>} />
                      <Route path="network" element={<ProtectedRoute><GlobalNetwork /></ProtectedRoute>} />
                      <Route path="network/browse" element={<ProtectedRoute><GraphIndex /></ProtectedRoute>} />
                      <Route path="network/:patientId" element={<ProtectedRoute><CaseNetwork /></ProtectedRoute>} />
                      {/* Projects grid/list workspace */}
                      <Route path="dashboard" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'accounts', 'lab', 'clinic', 'user']}>
                          <Dashboard />
                        </ProtectedRoute>
                      } />
                      {/* Legacy role dashboard URLs — funnel through RoleHome (/home) which picks the right one per role */}
                      <Route path="doctor-dashboard" element={<Navigate to="/home" replace />} />
                      <Route path="client-dashboard" element={<Navigate to="/home" replace />} />
                      <Route path="user-dashboard" element={<Navigate to="/home" replace />} />
                      <Route path="finance" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'accounts', 'coordinator']}
                          moduleAccess={{ accounts: 'full', coordinator: 'read' }}
                        >
                          <FinancialDashboard />
                        </ProtectedRoute>
                      } />
                      <Route path="inbox" element={<ProtectedRoute><Inbox /></ProtectedRoute>} />
                      {/* Legacy /inbox/next and /inbox/all → unified tabbed shell */}
                      <Route path="inbox/next" element={<Navigate to="/inbox?view=next" replace />} />
                      <Route path="inbox/all"  element={<Navigate to="/inbox?view=all"  replace />} />
                      <Route path="search" element={<ProtectedRoute><GlobalSearch /></ProtectedRoute>} />
                      <Route path="admin/visual-guides" element={<ProtectedRoute requireAdmin><AdminVisualGuides /></ProtectedRoute>} />
                      <Route path="admin/tools" element={<ProtectedRoute requireAdmin><ToolsLibrary /></ProtectedRoute>} />
                      <Route path="admin/automation" element={<ProtectedRoute requireAdmin><AdminAutomation /></ProtectedRoute>} />
                      <Route path="admin/health" element={<ProtectedRoute requireAdmin><AdminHealth /></ProtectedRoute>} />
                      <Route path="admin/ai-usage" element={<ProtectedRoute requireAdmin><AdminAIUsage /></ProtectedRoute>} />
                      <Route path="admin/data-quality" element={<ProtectedRoute requireAdmin><AdminDataQuality /></ProtectedRoute>} />
                      <Route path="admin/permissions-matrix" element={<ProtectedRoute requireAdmin><AdminPermissionsMatrix /></ProtectedRoute>} />
                      <Route path="admin/roles" element={<ProtectedRoute requireAdmin><AdminRolePermissions /></ProtectedRoute>} />
                      <Route path="admin/knowledge-base" element={<ProtectedRoute requirePermission={{ module: 'knowledge', action: 'administer' }}><AdminKnowledgeBase /></ProtectedRoute>} />
                      <Route path="admin/critical-transitions" element={<ProtectedRoute requireAdmin><AdminCriticalTransitions /></ProtectedRoute>} />
                      <Route path="admin/catalog" element={<ProtectedRoute requireAdmin><AdminCatalogIO /></ProtectedRoute>} />
                      <Route path="admin/share-audit" element={<ProtectedRoute requireAdmin><AdminShareAudit /></ProtectedRoute>} />
                      <Route path="tools" element={<ProtectedRoute><Tools /></ProtectedRoute>} />
                      <Route path="tools/:slug" element={<ProtectedRoute><ToolViewer /></ProtectedRoute>} />
                      <Route path="analytics" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'accounts', 'coordinator']}
                          moduleAccess={{ accounts: 'full', coordinator: 'read' }}
                        >
                          <Analytics />
                        </ProtectedRoute>
                      } />
                      <Route path="analytics/vendors" element={
                        <ProtectedRoute allowedRoles={['admin', 'accounts', 'coordinator']}>
                          <VendorPerformance />
                        </ProtectedRoute>
                      } />
                    </Route>
                    <Route path="/report/:token" element={<ReportView />} />
                    <Route path="/journey/:token" element={<JourneyView />} />
                    <Route path="/phase/:token" element={<JourneyView shareType="phase" />} />
                    <Route path="/v/:id" element={<PublicConsentVerify />} />
                    <Route path="/kiosk" element={<ProtectedRoute allowedRoles={['admin', 'receptionist', 'coordinator']}><KioskCheckIn /></ProtectedRoute>} />
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                  </Suspense>
                </SessionGuard>
                </BrowserRouter>
              </TooltipProvider>
            </FabRegistryProvider>
            </RelationalNavProvider>
            </NotificationsProvider>
            </PermissionsProvider>
            </AuthBootstrapProvider>
          </ImpersonationProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
