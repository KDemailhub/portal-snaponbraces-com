/**
 * PageHeader + Section — the top two depth levels
 * (docs/visual-hierarchy-proposal.md §2).
 *
 * PAGE     h1 21px/600 heading font · breadcrumb + status + ONE primary action
 * SECTION  no background · 11px uppercase tracked label · hairline above
 */
import * as React from 'react';
import { Link } from '@/lib/router-compat';
import { cn } from '@/lib/utils';

export interface PageHeaderProps {
  title: React.ReactNode;
  /** Small crumb above the title, e.g. "Billing". Optional link. */
  eyebrow?: React.ReactNode;
  eyebrowTo?: string;
  /** One line under the title — who/what this record belongs to. */
  subtitle?: React.ReactNode;
  /** Status badge or similar; keeps its width while the title truncates. */
  status?: React.ReactNode;
  /** THE single primary (filled) action for the page, plus at most a ⋯ menu. */
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  eyebrow,
  eyebrowTo,
  subtitle,
  status,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div className={cn('mb-4 space-y-2', className)}>
      {eyebrow && (
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
          {eyebrowTo ? (
            <Link to={eyebrowTo} className="hover:underline">
              {eyebrow}
            </Link>
          ) : (
            eyebrow
          )}
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:flex sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate font-heading text-[21px] font-semibold leading-tight text-foreground">
            {title}
          </h1>
          {subtitle && (
            <div className="mt-0.5 truncate text-[13px] text-muted-foreground">{subtitle}</div>
          )}
        </div>
        {status && <div className="shrink-0">{status}</div>}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 sm:justify-end [&>*]:min-h-11 sm:[&>*]:min-h-9">
          {actions}
        </div>
      )}
    </div>
  );
}

export interface SectionProps {
  label: React.ReactNode;
  /** Right-hand meta, e.g. a count. */
  meta?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export function Section({ label, meta, className, children }: SectionProps) {
  return (
    <section className={cn('border-t border-border pt-3', className)}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </h2>
        {meta && <span className="shrink-0 text-[11px] text-muted-foreground">{meta}</span>}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export default PageHeader;
