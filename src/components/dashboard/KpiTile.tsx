/**
 * KpiTile — compact metric card. Click to deep-link into the related list.
 * Used by the role dashboards (RoleDashboardOverview).
 */
import { Link } from '@/lib/router-compat';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { LucideIcon } from 'lucide-react';

export interface KpiTileProps {
  label: string;
  value: number | string;
  to?: string;
  icon?: LucideIcon;
  tone?: 'default' | 'warn' | 'bad' | 'good';
  hint?: string;
}

const TONE: Record<NonNullable<KpiTileProps['tone']>, string> = {
  default: 'border-border',
  warn: 'border-amber-300 dark:border-amber-700',
  bad: 'border-destructive/50',
  good: 'border-emerald-300 dark:border-emerald-700',
};

export default function KpiTile({ label, value, to, icon: Icon, tone = 'default', hint }: KpiTileProps) {
  const body = (
    <Card className={cn('hover:shadow-md transition-shadow border', TONE[tone])}>
      <CardContent className="p-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground truncate">{label}</p>
          <p className="text-2xl font-bold tabular-nums leading-tight">{value}</p>
          {hint && <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{hint}</p>}
        </div>
        {Icon && <Icon className="w-5 h-5 text-muted-foreground shrink-0" />}
      </CardContent>
    </Card>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
}
