/**
 * Typed-address recipients: admins may message an address that isn't on file.
 * The address becomes a lightweight contact record so it is reusable, appears
 * in reports, and later links to a login or a fuller record without losing the
 * message history — messages point at the record, not at the raw address.
 */
import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export const findOrCreateMessageContact = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const d = (data ?? {}) as Record<string, unknown>;
    const email = typeof d.email === 'string' ? d.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('A valid email address is required');
    const name = typeof d.name === 'string' ? d.name.trim().slice(0, 120) : '';
    return { email, name };
  })
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc('has_role', {
      _user_id: context.userId,
      _role: 'admin',
    });
    if (!isAdmin) throw new Error('Only administrators can message a new address');

    // An address already on file always wins, so nothing is duplicated.
    const { data: existing, error: existingError } = await context.supabase
      .from('settings_entities')
      .select('id, entity_name, entity_type, contact_person, email')
      .eq('is_deleted', false)
      .ilike('email', data.email)
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing) return { ...(existing as Record<string, unknown>), created: false };

    // Keep the signed-in identity on the insert. The database's organisation
    // guard uses it to confirm platform-admin status and stamp the right org.
    const { data: created, error } = await context.supabase
      .from('settings_entities')
      .insert({
        entity_name: data.name || data.email,
        entity_type: 'Contact',
        contact_person: data.name || null,
        email: data.email,
        notes: 'Created from a direct message',
      })
      .select('id, entity_name, entity_type, contact_person, email')
      .single();
    if (error) throw error;
    return { ...(created as Record<string, unknown>), created: true };
  });
