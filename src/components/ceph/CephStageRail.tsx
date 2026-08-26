/**
 * CephStageRail — the stage-by-stage rail that replaces a flat tab strip.
 *
 * Each stage carries its own progress line, so the state of the analysis is
 * readable without opening the stage: how many landmarks are placed, whether the
 * film is calibrated, how many regions are planned, whether the report is out.
 */
import { Check, AlertTriangle } from 'lucide-react';

export interface Stage {
  key: string;
  label: string;
  hint: string;
  done?: boolean;
  warn?: boolean;
}

interface Props {
  stages: Stage[];
  value: string;
  onChange: (key: string) => void;
}

export default function CephStageRail({ stages, value, onChange }: Props) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Analysis stages">
      {stages.map((s, i) => {
        const active = s.key === value;
        return (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(s.key)}
            className={`shrink-0 min-w-[8.5rem] text-left rounded-md border px-3 py-2 transition-colors ${
              active ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'
            }`}
          >
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <span className={`text-[10px] rounded-full w-4 h-4 grid place-items-center ${
                active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
              }`}
              >
                {i + 1}
              </span>
              {s.label}
              {s.done && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
              {s.warn && <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />}
            </span>
            <span className="block text-[11px] text-muted-foreground mt-0.5 leading-snug">{s.hint}</span>
          </button>
        );
      })}
    </div>
  );
}
