/**
 * useOpenLink — the one way a notification, inbox row or activity row opens its
 * target. If the page would refuse this role, we say so in plain words instead
 * of navigating into "No access to this section".
 */
import { useNavigate } from '@/lib/router-compat';
import { toast } from 'sonner';
import { useRole } from '@/hooks/useRole';
import { canOpenRoute } from '@/lib/route-access';

export function useOpenLink() {
  const navigate = useNavigate();
  const { role } = useRole();

  /** Returns true when it navigated. */
  const openLink = (path: string | null | undefined): boolean => {
    if (!path) return false;
    if (!canOpenRoute(role, path)) {
      toast.info('Someone else handles this', {
        description: 'This update is for your information — opening it needs an account with access to that section.',
      });
      return false;
    }
    navigate(path);
    return true;
  };

  const canOpen = (path: string | null | undefined) => !!path && canOpenRoute(role, path);

  return { openLink, canOpen };
}
