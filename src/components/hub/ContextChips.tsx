/**
 * ContextChips — role-scoped suggestion chips below the IntentBar.
 * Glows the chip linked to the top open agent_alert via useProactiveNudge.
 * Includes an "explain why" popover citing the alert (Grounded-Data Rule).
 */
import { Brain, UserPlus, Stethoscope, Calendar, Receipt, AlertTriangle, Package, Activity, Workflow, HelpCircle, X, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { getRoleChips, type IntentChip } from '@/lib/intent-chips';
import { useProactiveNudge, type Nudge } from '@/hooks/useProactiveNudge';

const ICONS: Record<string, LucideIcon> = {
  Brain, UserPlus, Stethoscope, Calendar, Receipt, AlertTriangle, Package, Activity, Workflow,
};

interface Props {
  role?: string | null;
  onPick: (chip: IntentChip) => void;
}

export function ContextChips({ role, onPick }: Props) {
  const chips = getRoleChips(role);
  const { nudge, chipKey, dismiss } = useProactiveNudge(role ?? undefined);

  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {chips.map((chip) => {
        const Icon = chip.icon ? ICONS[chip.icon] : null;
        const glow = chipKey === chip.key && nudge;
        return (
          <div key={chip.key} className="flex items-center">
            <Button
              variant={glow ? 'default' : 'outline'}
              size="sm"
              className={cn(
                'rounded-full transition-all',
                glow && 'animate-pulse ring-2 ring-destructive/50 shadow-lg',
              )}
              onClick={() => onPick(chip)}
            >
              {Icon && <Icon className="h-3.5 w-3.5 mr-1.5" />}
              {chip.label}
            </Button>
            {glow && nudge && <NudgeExplain nudge={nudge} />}
            {glow && nudge && (
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 ml-0.5"
                aria-label="Dismiss this nudge"
                title="Dismiss"
                onClick={(e) => { e.stopPropagation(); void dismiss(); }}
              >
                <X className="h-3.5 w-3.5 text-muted-foreground" />
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function NudgeExplain({ nudge }: { nudge: Nudge }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="h-6 w-6 ml-1" aria-label="Explain this nudge">
          <HelpCircle className="h-3.5 w-3.5 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" className="w-72">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Badge variant={nudge.severity === 'critical' ? 'destructive' : 'secondary'}>
              {nudge.severity}
            </Badge>
            <span className="text-xs text-muted-foreground">{nudge.alert_type}</span>
          </div>
          <p className="text-sm">{nudge.summary}</p>
          {nudge.ref_table && (
            <p className="text-xs text-muted-foreground">
              Source: <code>{nudge.ref_table}</code>
              {nudge.ref_id ? ` · ${nudge.ref_id.slice(0, 8)}…` : ''}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
