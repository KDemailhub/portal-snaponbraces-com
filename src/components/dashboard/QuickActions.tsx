/**
 * QuickActions — role-aware CTA grid. Each action is gated by usePermissions
 * so we never show something the user can't actually do.
 */
import { Link } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Plus, FilePlus2, CalendarPlus, Receipt, Inbox, ClipboardList, QrCode, Wrench } from 'lucide-react';
import { usePermissions } from '@/hooks/usePermissions';
import { useRole } from '@/hooks/useRole';

interface Action {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  show: boolean;
}

export default function QuickActions() {
  const { can } = usePermissions();
  const { role, isAdmin, isDoctor, isCoordinator, isAccounts, isProduction, isDispatch, isCustomerAgent } = useRole();

  const actions: Action[] = [
    { label: 'New project',     to: '/case-submission/new', icon: Plus,         show: isAdmin || isCoordinator || isCustomerAgent || can('crm', 'create') },
    { label: 'New invoice',     to: '/billing/new',         icon: FilePlus2,    show: isAdmin || isAccounts || can('invoicing', 'create') },
    { label: 'New appointment', to: '/appointments?action=new', icon: CalendarPlus, show: isAdmin || isCoordinator || isDoctor || isCustomerAgent || can('appointments', 'create') },
    { label: 'Add expense',     to: '/billing/expenses',    icon: Receipt,      show: isAdmin || isAccounts || isCoordinator },
    { label: 'New job',         to: '/production/new',      icon: Wrench,       show: isAdmin || isProduction || isDispatch || can('production', 'create') },
    { label: 'My To-Do',         to: '/inbox',               icon: Inbox,        show: true },
    { label: 'Clinical notes',  to: '/clinical-notes',      icon: ClipboardList, show: isAdmin || isDoctor || isCoordinator },
    { label: 'Scan QR',         to: '/scan',                icon: QrCode,       show: true },
  ].filter(a => a.show);

  if (actions.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Quick actions</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {actions.map(a => (
          <Button key={a.label} asChild variant="outline" size="sm" className="justify-start h-auto py-2">
            <Link to={a.to}>
              <a.icon className="w-4 h-4 mr-2" /> <span className="truncate">{a.label}</span>
            </Link>
          </Button>
        ))}
      </CardContent>
    </Card>
  );
}
