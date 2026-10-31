/**
 * PageHeader — standard 3-row header used across module pages.
 *
 * Row 1: breadcrumb (optional)
 * Row 2: title + description + primary action (right)
 * Row 3: filter / search / view-toggle slot (optional)
 *
 * Keeps every list/index page visually consistent so the app feels
 * predictable as users move between modules.
 */
import { ReactNode } from 'react';
import { Link } from '@/lib/router-compat';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface Crumb {
  label: string;
  to?: string;
}

interface Props {
  title: string;
  description?: ReactNode;
  breadcrumbs?: Crumb[];
  actions?: ReactNode;
  toolbar?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  toolbar,
  className,
}: Props) {
  return (
    <header className={cn('space-y-3 pb-4 border-b border-border/60 mb-4', className)}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-muted-foreground [overflow-wrap:anywhere]"
        >
          {breadcrumbs.map((c, i) => (
            <span key={`${c.label}-${i}`} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="h-3 w-3 opacity-60" />}
              {c.to ? (
                <Link to={c.to} className="hover:text-foreground transition-colors">
                  {c.label}
                </Link>
              ) : (
                <span className="text-foreground/80">{c.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}

      <div className="grid min-w-0 grid-cols-1 items-start gap-3 sm:flex sm:flex-wrap sm:justify-between">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{title}</h1>
          {description && (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          )}
        </div>
        {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:shrink-0 [&>button]:max-w-full [&>button]:whitespace-normal">{actions}</div>}
      </div>

      {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
    </header>
  );
}

export default PageHeader;