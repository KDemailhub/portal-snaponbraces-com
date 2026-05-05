/**
 * KanbanHelpPopover — small "?" button shown in Kanban headers. Opens a popover
 * legend that explains what each icon-only action means, plus auto-fades the
 * first time it's seen so new users get a hint.
 */
import { useEffect, useState } from 'react';
import { HelpCircle, ArrowRightCircle, Link2, History, ExternalLink, Share2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';

const SEEN_KEY = 'kanban:helpSeen';

const LEGEND: Array<{ icon: any; label: string; meaning: string }> = [
  { icon: ArrowRightCircle, label: 'Move',     meaning: 'Transfer card to another lane / module' },
  { icon: Link2,            label: 'Link',     meaning: 'Derive or attach a related entity (plan ⇆ job ⇆ invoice)' },
  { icon: History,          label: 'History',  meaning: 'View status changes, who moved it, and when' },
  { icon: ExternalLink,     label: 'Open',     meaning: 'Open the full record in its module' },
  { icon: Share2,           label: 'Share',    meaning: 'Generate a public share link for this card' },
];

export default function KanbanHelpPopover() {
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(SEEN_KEY)) {
        setHint(true);
        localStorage.setItem(SEEN_KEY, '1');
        const t = setTimeout(() => setHint(false), 5000);
        return () => clearTimeout(t);
      }
    } catch { /* noop */ }
  }, []);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={`h-7 w-7 p-0 ${hint ? 'animate-pulse text-primary' : ''}`}
          aria-label="Kanban icon legend"
          title="Icon legend"
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3">
        <p className="text-xs font-semibold mb-2">Kanban actions</p>
        <ul className="space-y-1.5">
          {LEGEND.map(({ icon: Icon, label, meaning }) => (
            <li key={label} className="flex items-start gap-2 text-[11px]">
              <Icon className="w-3.5 h-3.5 mt-0.5 text-muted-foreground shrink-0" />
              <span><span className="font-medium">{label}</span> — <span className="text-muted-foreground">{meaning}</span></span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[10px] text-muted-foreground">Hover any icon-only button on a card to see its label.</p>
      </PopoverContent>
    </Popover>
  );
}
