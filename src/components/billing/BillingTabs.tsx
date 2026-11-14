/**
 * BillingTabs — sticky strip mounted at the top of every billing-related page
 * (Invoices list, Expenses, Receipts, Financial Ledger) so the four surfaces
 * feel like one module instead of four siblings hanging off the sidebar.
 *
 * Visible per-tab based on role visibility from the existing route guards in
 * App.tsx — we mirror the most permissive set here so the tabs simply reflect
 * what the user can already reach.
 */
import { NavLink, useLocation } from '@/lib/router-compat';
import { FileText, DollarSign, Receipt, BarChart3, FileSignature, Percent } from 'lucide-react';
import { useRole } from '@/hooks/useRole';

type Tab = { to: string; label: string; icon: typeof FileText; show: boolean };

export default function BillingTabs() {
  const { isAdmin, isAccounts, isCoordinator, isSales, isCustomerAgent, isReceptionist, isDentist, isPatient } = useRole();
  const { pathname } = useLocation();

  const canSeeAny =
    isAdmin || isAccounts || isCoordinator || isSales || isCustomerAgent || isReceptionist || isDentist || !isPatient;
  if (!canSeeAny) return null;

  const tabs: Tab[] = [
    { to: '/billing',          label: 'Invoices',  icon: FileText,    show: true },
    { to: '/billing/estimates', label: 'Estimates', icon: FileSignature, show: isAdmin || isAccounts || isReceptionist || isSales },
    { to: '/billing/expenses', label: 'Expenses',  icon: DollarSign,  show: isAdmin || isAccounts || isCoordinator },
    { to: '/billing/receipts', label: 'Receipts',  icon: Receipt,     show: true },
    { to: '/finance',          label: 'Finance Overview', icon: BarChart3,   show: isAdmin || isAccounts || isCoordinator },
    { to: '/finance/ledger',   label: 'Earnings & Shares', icon: BarChart3, show: isAdmin || isAccounts },
    { to: '/finance/rate-cards', label: 'Share Rates & Terms', icon: Percent, show: isAdmin || isAccounts },
  ];

  return (
    <div className="border-b bg-card/60 backdrop-blur sticky top-0 z-[5]">
      <div className="container mx-auto px-3 sm:px-4">
        <nav className="flex items-center gap-1 overflow-x-auto scrollbar-thin" aria-label="Billing sections">
          {tabs.filter((t) => t.show).map((t) => {
            const active =
              t.to === '/billing'
                ? pathname === '/billing' || (pathname.startsWith('/billing/') && !pathname.startsWith('/billing/expenses') && !pathname.startsWith('/billing/receipts') && !pathname.startsWith('/billing/estimate'))
                : t.to === '/billing/estimates'
                ? pathname.startsWith('/billing/estimate')
                : pathname.startsWith(t.to);
            const linkClassName = `inline-flex items-center gap-1.5 px-3 h-9 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
              active
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
            }`;
            return (
              <NavLink
                key={t.to}
                to={t.to}
                className={linkClassName}
              >
                <t.icon className="h-3.5 w-3.5" />
                {t.label}
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}