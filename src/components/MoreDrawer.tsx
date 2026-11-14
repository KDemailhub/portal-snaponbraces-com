/**
 * MoreDrawer — mobile "More" sheet.
 *
 * Every destination is filtered through `canOpenRoute` (src/lib/route-access.ts)
 * in addition to its role/permission gate, so the drawer never offers a link
 * whose page would answer "No access to this section". Groups whose items all
 * disappear are not rendered at all — no empty headings.
 */
import { useNavigate } from '@/lib/router-compat';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  LayoutGrid, Columns3, FolderOpen, CreditCard, BarChart3,
  UserCog, Settings, Archive, History, FileText, Bell,
  User, Factory, Truck, Package, Contact, DollarSign, Receipt,
  Calendar, ClipboardList, Sparkles, Brain, Inbox, Users, Wrench, MessageSquare, ShoppingCart,
} from 'lucide-react';
import { Badge as BadgeUI } from '@/components/ui/badge';
import { usePendingCaptureCount } from '@/hooks/useQuickCaptures';
import { useNavCounts } from '@/hooks/useNavCounts';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { useRouteAccess } from '@/hooks/useRouteAccess';
import ThemeToggle from './ThemeToggle';
import { roleLabel } from '@/lib/role-vocabulary';
import { canSee } from '@/lib/role-modules';
import { permModuleForNav } from '@/lib/org-modules';
import { useOrgModules } from '@/hooks/useOrgModules';

interface MoreDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Item = { route: string; icon: any; label: string; show: boolean; badge?: number };

export default function MoreDrawer({ open, onOpenChange }: MoreDrawerProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin, isStaff, isProduction, isCoordinator, isDispatch, isDesigner, isAccounts, isCustomerAgent, isSales, isReceptionist, isDentist, role } = useRole();
  const { canOpen } = useRouteAccess();
  const { data: captureCount = 0 } = usePendingCaptureCount();
  const { messagesUnread } = useNavCounts();
  const { can, loading: permsLoading } = usePermissions();
  const { isModuleEnabled } = useOrgModules();
  // Same Shop rule as the side menu: role sees Shop AND the organisation has it on.
  const showShop = canSee(role, 'shop') && isModuleEnabled(permModuleForNav('shop'));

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

  /** Role gate AND the page actually opening for this role. */
  const visible = (items: Item[]) => items.filter((i) => i.show && canOpen(i.route));

  const groups: Array<{ label: string; items: Item[] }> = [
    {
      label: 'General',
      items: [
        { route: '/', icon: LayoutGrid, label: 'Home', show: true },
        { route: '/messages', icon: MessageSquare, label: 'Messages', show: true, badge: messagesUnread },
        { route: '/dashboard', icon: Users, label: 'Projects', show: true },
        { route: '/command', icon: Sparkles, label: 'Search & Ask', show: true },
        { route: '/admin/knowledge-base', icon: Brain, label: 'Knowledge Base', show: isAdmin },
        { route: '/kanban', icon: Columns3, label: 'Status Board', show: gate(isAdmin || isCoordinator || isCustomerAgent || isSales, 'kanban') },
        { route: '/inbox', icon: Inbox, label: 'My To-Do', show: true, badge: captureCount },
        { route: '/inbox/all', icon: Inbox, label: "Everyone's To-Do", show: isAdmin },
        { route: '/submitted-cases', icon: FolderOpen, label: 'Case Requests', show: true },
        { route: '/crm', icon: Contact, label: 'Contacts', show: showCRM },
        { route: '/assets', icon: FolderOpen, label: 'All Files', show: gate(true, 'assets') },
        { route: '/tools', icon: Wrench, label: 'Tools', show: true },
      ],
    },
    {
      label: 'Clinical',
      items: [
        { route: '/appointments', icon: Calendar, label: 'Appointments', show: showClinical },
        { route: '/consent-forms', icon: ClipboardList, label: 'Consent Forms', show: showClinical },
      ],
    },
    {
      label: 'Production',
      items: [
        { route: '/production', icon: Factory, label: 'Production Board', show: showProduction && gate(isAdmin || isProduction || isCoordinator || isDesigner, 'production') },
        { route: '/dispatch', icon: Truck, label: 'Dispatch', show: showProduction && gate(isAdmin || isDispatch || isCoordinator, 'dispatch') },
        { route: '/inventory', icon: Package, label: 'Inventory', show: gate(true, 'inventory') },
      ],
    },
    {
      label: 'Shop',
      items: [
        { route: '/shop', icon: ShoppingCart, label: 'Shop', show: showShop },
        { route: '/my-orders', icon: Receipt, label: 'My orders', show: showShop },
      ],
    },
    {
      label: 'Billing',
      items: [
        { route: '/billing', icon: CreditCard, label: 'Invoices', show: gate(true, 'invoicing') },
        { route: '/billing/expenses', icon: DollarSign, label: 'Expenses', show: gate(isAdmin || isAccounts || isCoordinator, 'invoicing') },
        { route: '/billing/receipts', icon: Receipt, label: 'Receipts', show: gate(true, 'invoicing') },
        { route: '/finance', icon: BarChart3, label: 'Finance Overview', show: showFinance },
      ],
    },
    {
      label: 'Settings',
      items: [
        { route: '/team', icon: UserCog, label: 'Team', show: isAdmin },
        { route: '/preset-forms', icon: FileText, label: 'Forms & Lists', show: isAdmin },
        { route: '/notification-settings', icon: Bell, label: 'Email & Alert Templates', show: isAdmin },
        { route: '/settings', icon: Settings, label: 'Settings', show: isAdmin },
        { route: '/archives', icon: Archive, label: 'Archived Items', show: isAdmin },
        { route: '/audit-logs', icon: History, label: 'Activity History', show: isAdmin || isStaff },
      ],
    },
    {
      label: 'Account',
      items: [
        { route: '/profile', icon: User, label: 'Profile', show: true },
        { route: '/install', icon: Sparkles, label: 'Install App', show: true },
      ],
    },
  ];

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
            <Badge variant="secondary" className="text-[10px] mt-0.5">{roleLabel(role)}</Badge>
          </div>
        </div>

        <Separator className="my-2" />

        {groups.map((group) => {
          const items = visible(group.items);
          if (items.length === 0) return null;
          return (
            <div key={group.label}>
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-1 mb-1">{group.label}</p>
              <div className="space-y-0.5 mb-3">
                {items.map((item) => (
                  <Button
                    key={item.route}
                    variant="ghost"
                    className="w-full min-w-0 justify-start gap-3 h-11 text-sm"
                    onClick={() => go(item.route)}
                  >
                    <item.icon className="h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                    {item.badge && item.badge > 0 ? (
                      <BadgeUI variant="destructive" className="h-4 px-1.5 text-[10px]">{item.badge}</BadgeUI>
                    ) : null}
                  </Button>
                ))}
              </div>
            </div>
          );
        })}

        {/* Sign-out lives in the Header overflow popover to avoid duplicate UX */}
        <Separator className="my-2" />
        <div className="flex items-center justify-between px-1">
          <span className="text-xs text-muted-foreground">Theme</span>
          <ThemeToggle />
        </div>
      </SheetContent>
    </Sheet>
  );
}
