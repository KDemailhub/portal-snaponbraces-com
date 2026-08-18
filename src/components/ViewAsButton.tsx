/**
 * ViewAsButton — the single "View as" control used on every People surface.
 *
 * Nothing about the rules lives here: view-as is platform-admin only, never
 * another platform admin and never yourself, and the database refuses all three
 * regardless of what this button renders. This only keeps the affordance
 * identical wherever a person is listed.
 */
import { Button } from '@/components/ui/button';
import { Eye } from 'lucide-react';
import { useNavigate } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useImpersonation } from '@/hooks/useImpersonation';

interface Props {
  userId: string;
  label?: string | null;
  /** The person's GLOBAL role — admin-on-admin is refused, so the button hides. */
  globalRole?: string | null;
  variant?: 'icon' | 'button';
}

export default function ViewAsButton({ userId, label, globalRole, variant = 'button' }: Props) {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { startImpersonation } = useImpersonation();
  const navigate = useNavigate();

  if (!isAdmin || userId === user?.id || globalRole === 'admin') return null;

  const open = async () => {
    await startImpersonation(userId);
    navigate('/home');
  };

  const title = `View as ${label || 'this person'} (read-only)`;

  if (variant === 'icon') {
    return (
      <Button variant="ghost" size="icon" className="h-7 w-7 text-primary" onClick={open} title={title}>
        <Eye className="w-3 h-3" />
      </Button>
    );
  }
  return (
    <Button size="sm" variant="outline" className="gap-1" onClick={open} title={title}>
      <Eye className="h-3.5 w-3.5" /> View as
    </Button>
  );
}