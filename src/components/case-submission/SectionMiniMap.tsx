import { cn } from '@/lib/utils';
import { Check } from 'lucide-react';

export type SectionStatus = 'empty' | 'partial' | 'complete';

export interface MiniSection {
  id: string;
  label: string;
  status: SectionStatus;
}

interface Props {
  sections: MiniSection[];
  /** Currently active section id (optional, for highlight) */
  activeId?: string;
}

const dotClass = (s: SectionStatus) => {
  if (s === 'complete') return 'bg-success border-success';
  if (s === 'partial') return 'bg-warning border-warning';
  return 'bg-muted border-border';
};

const scrollTo = (id: string) => {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

export default function SectionMiniMap({ sections, activeId }: Props) {
  return (
    <>
      {/* Desktop sticky right rail */}
      <aside className="hidden xl:block fixed right-6 top-1/2 -translate-y-1/2 z-20">
        <div className="bg-card/95 backdrop-blur border rounded-full shadow-lg py-3 px-2 flex flex-col gap-1">
          {sections.map(s => (
            <button
              key={s.id}
              type="button"
              onClick={() => scrollTo(s.id)}
              className={cn(
                'group flex items-center gap-2 px-2 py-1.5 rounded-full transition-colors',
                activeId === s.id ? 'bg-accent' : 'hover:bg-accent/50'
              )}
              title={s.label}
            >
              <span className={cn(
                'h-3 w-3 rounded-full border-2 flex items-center justify-center',
                dotClass(s.status)
              )}>
                {s.status === 'complete' && <Check className="h-2 w-2 text-success-foreground" strokeWidth={4} />}
              </span>
              <span className="text-xs font-medium opacity-0 group-hover:opacity-100 transition-opacity max-w-0 group-hover:max-w-[120px] overflow-hidden whitespace-nowrap">
                {s.label}
              </span>
            </button>
          ))}
        </div>
      </aside>

      {/* Mobile/tablet top progress chips */}
      <div className="xl:hidden sticky top-16 z-10 bg-background/95 backdrop-blur border-b py-2 -mx-4 px-4 mb-3">
        <div className="flex items-center gap-2 overflow-x-auto">
          {sections.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => scrollTo(s.id)}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium whitespace-nowrap transition-colors',
                activeId === s.id ? 'bg-accent border-primary' : 'bg-card hover:bg-accent/50'
              )}
            >
              <span className={cn('h-2 w-2 rounded-full', dotClass(s.status))} />
              <span>{i + 1}. {s.label}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
