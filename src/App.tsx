import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "@/hooks/useTheme";
import { AuthProvider } from "@/hooks/useAuth";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { RelationalNavProvider } from "@/hooks/useRelationalNav";
import { ImpersonationProvider } from "@/hooks/useImpersonation";
import RelationalPreviewDrawer from "@/components/RelationalPreviewDrawer";
import ImpersonationBanner from "@/components/ImpersonationBanner";
import ProtectedRoute from "@/components/ProtectedRoute";
import SessionGuard from "@/components/SessionGuard";
import Layout from "@/components/Layout";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import ResetPassword from "./pages/ResetPassword";
import Unsubscribe from "./pages/Unsubscribe";
import EmailUnsubscribe from "./pages/EmailUnsubscribe";
import PatientDetail from "./pages/PatientDetail";
import PlanEditor from "./pages/PlanEditor";
import ReportView from "./pages/ReportView";
import JourneyView from "./pages/JourneyView";
import TeamManagement from "./pages/TeamManagement";
import AdminActivate from "./pages/AdminActivate";
import Settings from "./pages/Settings";
import GlobalKanban from "./pages/GlobalKanban";
import AuditLogs from "./pages/AuditLogs";
import CaseSubmission from "./pages/CaseSubmission";
import SubmittedCases from "./pages/SubmittedCases";
import AdminArchives from "./pages/AdminArchives";
import Profile from "./pages/Profile";
import Billing from "./pages/Billing";
import BillingList from "./pages/BillingList";
import PresetForms from "./pages/PresetForms";
import NotificationSettings from "./pages/NotificationSettings";
import Notifications from "./pages/Notifications";
import NotFound from "./pages/NotFound";
import WorkOrderDetail from "./pages/WorkOrderDetail";
import Messages from "./pages/Messages";
import GlobalAssets from "./pages/GlobalAssets";
import ExpensesList from "./pages/ExpensesList";
import ReceiptsList from "./pages/ReceiptsList";
import CRMHub from "./pages/CRMHub";
import ProductionDashboard from "./pages/ProductionDashboard";
import ProductionPipeline from "./pages/ProductionPipeline";
import ProductionJobEntry from "./pages/ProductionJobEntry";
import DispatchDashboard from "./pages/DispatchDashboard";
import Inventory from "./pages/Inventory";
import FinancialDashboard from "./pages/FinancialDashboard";
import AppointmentCalendar from "./pages/AppointmentCalendar";
import ClinicalNotes from "./pages/ClinicalNotes";
import ConsentForms from "./pages/ConsentForms";
import ProcedureExecution from "./pages/ProcedureExecution";
import KioskCheckIn from "./pages/KioskCheckIn";

const queryClient = new QueryClient();

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <ImpersonationProvider>
            <SessionGuard>
            <RelationalNavProvider>
              <TooltipProvider>
                <Toaster />
                <Sonner />
                <BrowserRouter>
                  <ImpersonationBanner />
                  <RelationalPreviewDrawer />
                  <Routes>
                    <Route path="/auth" element={<Auth />} />
                    <Route path="/reset-password" element={<ResetPassword />} />
                    <Route path="/unsubscribe" element={<Unsubscribe />} />
                    <Route path="/email-unsubscribe" element={<EmailUnsubscribe />} />
                    <Route path="/admin-activate" element={<AdminActivate />} />
                    <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
                      <Route index element={<Index />} />
                      <Route path="patient/:id" element={<PatientDetail />} />
                      <Route path="plan/:id" element={
                        <ProtectedRoute allowedRoles={['admin', 'coordinator', 'doctor']} moduleAccess={{ coordinator: 'read', doctor: 'read' }}>
                          <PlanEditor />
                        </ProtectedRoute>
                      } />
                      <Route path="team" element={<ProtectedRoute requireAdmin><TeamManagement /></ProtectedRoute>} />
                      <Route path="kanban" element={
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
                      <Route path="case-submission" element={<CaseSubmission />} />
                      <Route path="case-submission/:id" element={<CaseSubmission />} />
                      <Route path="submitted-cases" element={<SubmittedCases />} />
                      <Route path="work-order/:id" element={<WorkOrderDetail />} />
                      <Route path="messages" element={<Messages />} />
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
                      <Route path="profile" element={<Profile />} />
                      <Route path="billing" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'accounts', 'sales', 'coordinator', 'customer_agent', 'lab', 'clinic', 'doctor', 'user']}
                          moduleAccess={{
                            accounts: 'full', sales: 'read', coordinator: 'read', customer_agent: 'read',
                            lab: 'read', clinic: 'read', doctor: 'read', user: 'read',
                          }}
                        >
                          <BillingList />
                        </ProtectedRoute>
                      } />
                      <Route path="billing/new" element={
                        <ProtectedRoute allowedRoles={['admin', 'accounts']} moduleAccess={{ accounts: 'full' }}>
                          <Billing />
                        </ProtectedRoute>
                      } />
                      <Route path="billing/:invoiceId" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'accounts', 'sales', 'coordinator', 'customer_agent', 'lab', 'clinic', 'doctor', 'user']}
                          moduleAccess={{
                            accounts: 'full', sales: 'read', coordinator: 'read', customer_agent: 'read',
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
                      <Route path="production/pipeline" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'production', 'coordinator', 'designer']}
                          moduleAccess={{ production: 'full', coordinator: 'full', designer: 'domain' }}
                        >
                          <ProductionPipeline />
                        </ProtectedRoute>
                      } />
                      <Route path="production/new" element={
                        <ProtectedRoute allowedRoles={['admin', 'production', 'coordinator', 'customer_agent']}>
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
                      <Route path="notifications" element={<Notifications />} />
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
                      <Route path="finance" element={
                        <ProtectedRoute
                          allowedRoles={['admin', 'accounts', 'coordinator']}
                          moduleAccess={{ accounts: 'full', coordinator: 'read' }}
                        >
                          <FinancialDashboard />
                        </ProtectedRoute>
                      } />
                    </Route>
                    <Route path="/report/:token" element={<ReportView />} />
                    <Route path="/journey/:token" element={<JourneyView />} />
                    <Route path="/phase/:token" element={<JourneyView shareType="phase" />} />
                    <Route path="/kiosk" element={<ProtectedRoute allowedRoles={['admin', 'receptionist', 'coordinator']}><KioskCheckIn /></ProtectedRoute>} />
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </BrowserRouter>
              </TooltipProvider>
            </RelationalNavProvider>
            </SessionGuard>
          </ImpersonationProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
