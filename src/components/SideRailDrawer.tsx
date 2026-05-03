/**
 * SideRailDrawer — reusable mobile slide-out + desktop sticky-rail wrapper.
 *
 * Pattern:
 *  - On <lg viewports we render a thin left-edge tab affordance. Tapping it
 *    opens a Sheet (left side, 90% width) that contains `children`.
 *  - On ≥lg viewports the drawer renders inline as a sticky panel so the
 *    main content beside it has full breathing room. If `inlineOnDesktop`
 *    is false, the same tab affordance is shown on desktop too.
 *
 * Used by the Reconciliation Ledger, CaseGraph filters, JourneyView stage
 * list, and any other dense module that needs a "≡ Filters/Index" surface
 * without competing for vertical space on phones.
 */
import { ReactNode, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { PanelLeft } from 'lucide-react';

interface Props {
  /** Vertical-tab + sheet title. */
  label: string;
  children: ReactNode;
  /** When true (default) the drawer becomes an inline sticky panel on lg+. */
  inlineOnDesktop?: boolean;
  /** Width class for the inline desktop panel (default w-80). */
  desktopWidth?: string;
  /** Optional icon override; defaults to PanelLeft. */
  icon?: ReactNode;
}

export default function SideRailDrawer({
  label,
  children,
  inlineOnDesktop = true,
  desktopWidth = 'w-80',
  icon,
}: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Mobile / tablet — slide-out sheet from the left. */}
      <div className={inlineOnDesktop ? 'lg:hidden' : ''}>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <button
              type="button"
              aria-label={`Open ${label}`}
              className="fixed left-0 top-1/2 -translate-y-1/2 z-30 bg-primary text-primary-foreground rounded-r-md shadow-lg px-1.5 py-3 flex flex-col items-center gap-1 hover:bg-primary/90 active:scale-95 transition"
            >
              {icon || <PanelLeft className="w-3.5 h-3.5" />}
              <span
                className="text-[10px] font-semibold tracking-wide uppercase"
                style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
              >
                {label}
              </span>
            </button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[90vw] sm:w-[420px] p-4 overflow-y-auto">
            <SheetHeader>
              <SheetTitle>{label}</SheetTitle>
            </SheetHeader>
            <div className="mt-4">{children}</div>
          </SheetContent>
        </Sheet>
      </div>

      {/* Desktop — inline sticky panel. */}
      {inlineOnDesktop && (
        <aside
          className={`hidden lg:block ${desktopWidth} shrink-0 sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto border rounded-lg bg-card p-3`}
          aria-label={label}
        >
          {children}
        </aside>
      )}
    </>
  );
}
