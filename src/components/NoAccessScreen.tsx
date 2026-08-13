/**
 * NoAccessScreen — friendly "you don't have access" state.
 *
 * Shown instead of a silent redirect when a role can reach a parent module but
 * not this specific sub-module, so users understand what to ask an admin for.
 */
import { Link } from '@tanstack/react-router';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Lock, ArrowLeft, LifeBuoy } from 'lucide-react';
import { useRole } from '@/hooks/useRole';

interface Props {
  /** What the user tried to open, in plain words. e.g. "Billing → Estimates" */
  area?: string;
  /** Optional detail, e.g. "requires the invoicing · approve permission". */
  requirement?: string;
}

export default function NoAccessScreen({ area, requirement }: Props) {
  const { role } = useRole();
  return (
    <div className="container max-w-lg py-16">
      <Card className="p-6 text-center space-y-4">
        <div className="mx-auto w-11 h-11 rounded-full bg-muted flex items-center justify-center">
          <Lock className="w-5 h-5 text-muted-foreground" />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">No access to {area ?? 'this section'}</h1>
          <p className="text-sm text-muted-foreground">
            Your role{role ? ` (${role.replace(/_/g, ' ')})` : ''} doesn’t include this area.
            {requirement ? ` It ${requirement}.` : ''} Everything else you can use is still available.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild size="sm" variant="outline" className="gap-1">
            <Link to="/"><ArrowLeft className="h-3.5 w-3.5" /> Back to home</Link>
          </Button>
          <Button asChild size="sm" variant="ghost" className="gap-1">
            <Link to="/messages"><LifeBuoy className="h-3.5 w-3.5" /> Ask an admin for access</Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}
