/**
 * notify() — central convenience layer over `sendNotification`.
 *
 * Why: callers across the app shouldn't need to remember which combination of
 * `userId | patientId | role` to pass for each event type. This helper resolves
 * the right recipient set declaratively and routes through the same
 * notification/email pipeline.
 *
 * Recipient resolution (any combination):
 *   - `to.userIds`   → explicit users
 *   - `to.role`      → all users with that role
 *   - `to.patientId` → patient + linked auth + assigned coordinators (handled
 *                       inside sendNotification)
 *
 * Emits one in-app notification + (optional) one email per unique recipient,
 * deduped by user_id.
 */
import { supabase } from '@/integrations/supabase/client';
import { sendNotification } from '@/lib/notifications';
import type { AppRole } from '@/hooks/useRole';

export interface NotifyArgs {
  eventType: string;
  placeholders?: Record<string, string>;
  link?: string;
  to: {
    userIds?: string[];
    role?: AppRole | AppRole[];
    patientId?: string;
  };
}

export async function notify({ eventType, placeholders = {}, link, to }: NotifyArgs) {
  const userIds = new Set<string>(to.userIds ?? []);

  if (to.role) {
    const roles = Array.isArray(to.role) ? to.role : [to.role];
    const { data } = await supabase
      .from('user_roles')
      .select('user_id')
      .in('role', roles as any);
    for (const r of data ?? []) userIds.add(r.user_id);
  }

  // patientId path goes through sendNotification's own resolver so demographic
  // email fallback + linked-coordinator expansion still works correctly.
  if (to.patientId) {
    await sendNotification({
      patientId: to.patientId,
      eventType,
      placeholders,
      link,
    });
  }

  await Promise.all(
    Array.from(userIds).map((userId) =>
      sendNotification({ userId, eventType, placeholders, link, patientId: to.patientId }),
    ),
  );
}
