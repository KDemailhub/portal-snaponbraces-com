import { useNavigate } from 'react-router-dom';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  LayoutGrid, Columns3, FolderOpen, CreditCard, BarChart3,
  UserCog, Settings, Archive, History, FileText, Bell,
  User, LogOut, Factory, Truck, Package, Contact, DollarSign, Receipt,
  Calendar, ClipboardList, Sparkles, Brain, Inbox, Users
} from 'lucide-react';
import { Badge as BadgeUI } from '@/components/ui/badge';
import { usePendingCaptureCount } from '@/hooks/useQuickCaptures';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { Wrench } from 'lucide-react';
import ThemeToggle from './ThemeToggle';

interface MoreDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function MoreDrawer({ open, onOpenChange }: MoreDrawerProps) {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const { isAdmin, isStaff, isProduction, isCoordinator, isDispatch, isDesigner, isAccounts, isCustomerAgent, isSales, isReceptionist, isDentist, role } = useRole();
  const { data: captureCount = 0 } = usePendingCaptureCount();
  const { can, loading: permsLoading } = usePermissions();

  const go = (route: string) => {
    onOpenChange(false);
    navigate(route);
  };

  const email = user?.email || '';
  const initials = email.slice(0, 2).toUpperCase();

  // Combined gate: role OR-allow + permission overlay (deny wins once perms loaded).
  const gate = (roleAllow: boolean, mod?: Parameters<typeof can>[0], action: Parameters<typeof can>[1] = 'view') => {
    if (!roleAllow) return false;
    if (permsLoading || !mod) return roleAllow;
    return can(mod, action);
  };

  const showProduction = gate(isAdmin || isProduction || isCoordinator || isDesigner || isDispatch, 'production');
  const showFinance = gate(isAdmin || isAccounts || isCoordinator, 'invoicing');
  const showCRM = gate(isAdmin || isSales || isCustomerAgent || isCoordinator, 'crm');
  const showClinical = gate(isAdmin || isCoordinator || isReceptionist || isDentist, 'clinical');

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-2xl max-h-[85vh] overflow-y-auto pb-8">
        {/* User Card */}
        <div className="flex items-center gap-3 py-3 px-1">
          <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-primary-foreground font-semibold text-sm">
            {initials}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">{email}</p>
            <Badge variant="secondary" className="text-[10px] mt-0.5">{role || 'user'}</Badge>
          </div>
        </div>

        <Separator className="my-2" />

        {/* Clinical */}
        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-1 mb-1">General</p>
        <div className="space-y-0.5 mb-3">
          <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/')}>
            <LayoutGrid className="h-4 w-4 text-primary" /> Dashboard
          </Button>
          <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/dashboard')}>
            <Users className="h-4 w-4 text-primary" /> Patients
          </Button>
          <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/command')}>
            <Sparkles className="h-4 w-4 text-primary" /> Command Center
          </Button>
          {isAdmin && (
            <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/agent/ingest')}>
              <Brain className="h-4 w-4 text-primary" /> Knowledge Engine
            </Button>
          )}
          {gate(isAdmin || isCoordinator || isCustomerAgent || isSales, 'kanban') && (
            <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/kanban')}>
              <Columns3 className="h-4 w-4 text-primary" /> Kanban Board
            </Button>
          )}
          <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/inbox')}>
            <Inbox className="h-4 w-4 text-primary" />
            <span className="flex-1 text-left">Quick Capture Inbox</span>
            {captureCount > 0 && <BadgeUI variant="destructive" className="h-4 px-1.5 text-[10px]">{captureCount}</BadgeUI>}
          </Button>
          {isAdmin && (
            <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/inbox/all')}>
              <Inbox className="h-4 w-4 text-primary" /> Inbox — All Users
            </Button>
          )}
          <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/submitted-cases')}>
            <FolderOpen className="h-4 w-4 text-primary" /> Submitted Cases
          </Button>
          {showCRM && (
            <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/crm')}>
              <Contact className="h-4 w-4 text-primary" /> CRM Hub
            </Button>
          )}
          {gate(true, 'assets') && (
            <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/assets')}>
              <FolderOpen className="h-4 w-4 text-primary" /> Global Assets
            </Button>
          )}
          <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/tools')}>
            <Wrench className="h-4 w-4 text-primary" /> Tools
          </Button>
        </div>

        {/* Clinical */}
        {showClinical && (
          <>
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-1 mb-1">Clinical</p>
            <div className="space-y-0.5 mb-3">
              <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/appointments')}>
                <Calendar className="h-4 w-4 text-primary" /> Appointments
              </Button>
              <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/consent-forms')}>
                <ClipboardList className="h-4 w-4 text-primary" /> Consent Forms
              </Button>
            </div>
          </>
        )}

        {/* Production */}
        {showProduction && (
          <>
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-1 mb-1">Production</p>
            <div className="space-y-0.5 mb-3">
              {gate(isAdmin || isProduction || isCoordinator || isDesigner, 'production') && (
                <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/production')}>
                  <Factory className="h-4 w-4 text-primary" /> Production Board
                </Button>
              )}
              {gate(isAdmin || isProduction || isCoordinator, 'production') && (
                <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/production/pipeline')}>
                  <Columns3 className="h-4 w-4 text-primary" /> Pipeline
                </Button>
              )}
              {gate(isAdmin || isDispatch || isCoordinator, 'dispatch') && (
                <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/dispatch')}>
                  <Truck className="h-4 w-4 text-primary" /> Dispatch
                </Button>
              )}
              {gate(isAdmin || isProduction || isCoordinator || isAccounts, 'assets') && (
                <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/inventory')}>
                  <Package className="h-4 w-4 text-primary" /> Inventory
                </Button>
              )}
            </div>
          </>
        )}

        {/* Billing */}
        {gate(true, 'invoicing') && (
          <>
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-1 mb-1">Billing</p>
            <div className="space-y-0.5 mb-3">
              <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/billing')}>
                <CreditCard className="h-4 w-4 text-primary" /> Invoices
              </Button>
              {gate(isAdmin || isAccounts || isCoordinator, 'invoicing') && (
                <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/billing/expenses')}>
                  <DollarSign className="h-4 w-4 text-primary" /> Expenses
                </Button>
              )}
              <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/billing/receipts')}>
                <Receipt className="h-4 w-4 text-primary" /> Receipts
              </Button>
              {showFinance && (
                <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/finance')}>
                  <BarChart3 className="h-4 w-4 text-primary" /> Financial Ledger
                </Button>
              )}
            </div>
          </>
        )}
        {/* Settings (admin + staff with domain access) */}
        {(isAdmin || isStaff) && (
          <>
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-1 mb-1">Settings</p>
            <div className="space-y-0.5 mb-3">
              {isAdmin && (
                <>
                  <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/team')}>
                    <UserCog className="h-4 w-4 text-primary" /> Team
                  </Button>
                  <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/preset-forms')}>
                    <FileText className="h-4 w-4 text-primary" /> Presets
                  </Button>
                  <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/notification-settings')}>
                    <Bell className="h-4 w-4 text-primary" /> Notification Templates
                  </Button>
                  <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/settings')}>
                    <Settings className="h-4 w-4 text-primary" /> Settings
                  </Button>
                  <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/archives')}>
                    <Archive className="h-4 w-4 text-primary" /> Archives
                  </Button>
                </>
              )}
              <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/audit-logs')}>
                <History className="h-4 w-4 text-primary" /> Activity Logs
              </Button>
            </div>
          </>
        )}

        {/* Account */}
        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-1 mb-1">Account</p>
        <div className="space-y-0.5 mb-3">
          <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm" onClick={() => go('/profile')}>
            <User className="h-4 w-4 text-primary" /> Profile
          </Button>
          <Button variant="ghost" className="w-full justify-start gap-3 h-10 text-sm md:hidden" onClick={() => go('/install')}>
            <Sparkles className="h-4 w-4 text-primary" /> Install App
          </Button>
          {/* Sign-out lives in the Header overflow popover to avoid duplicate UX */}
        </div>

        <Separator className="my-2" />
        <div className="flex items-center justify-between px-1">
          <span className="text-xs text-muted-foreground">Theme</span>
          <ThemeToggle />
        </div>
      </SheetContent>
    </Sheet>
  );
}
