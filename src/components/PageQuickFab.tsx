/**
 * PageQuickFab — mobile-only contextual FAB for list pages.
 *
 * Pages like Production, Inventory, CRM, Billing already render a "+" button
 * inside their PageHeader, but on mobile that button scrolls out of reach.
 * This component registers via `useRegisterFab` so it stacks correctly with
 * the global QuickCapture dock, and exposes a single bottom-right FAB on
 * small viewports.
 *
 * On desktop the page's existing header CTA remains the source of truth and
 * this FAB hides itself.
 */
import { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRegisterFab } from '@/hooks/useFabRegistry';

interface Props {
  id: string;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  /** Hide the FAB entirely (e.g. user lacks the relevant permission). */
  disabled?: boolean;
}

export default function PageQuickFab({ id, label, icon: Icon, onClick, disabled }: Props) {
  const { visible } = useRegisterFab(id, 15);
  if (disabled) return null;
  return (
    <div
      className={`md:hidden fixed right-4 z-30 bottom-[calc(var(--tabbar-h,0px)+88px)] ${visible ? '' : 'hidden'}`}
    >
      <Button size="lg" onClick={onClick} className="rounded-full shadow-lg gap-2" aria-label={label}>
        <Icon className="w-4 h-4" />
        <span className="text-sm">{label}</span>
      </Button>
    </div>
  );
}