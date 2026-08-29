import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export interface SavePlanEmbedInput {
  plan_id: string;
  section_key: string;
  url: string;
  label?: string | null;
  aspect?: string | null;
  mask_corners?: string[] | null;
}

const MASK_POSITIONS = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];

/** Admin-only: store or update the hidden viewer URL for one plan section. */
export const savePlanEmbed = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => {
    const i = (d ?? {}) as Partial<SavePlanEmbedInput>;
    if (!i.plan_id || !i.section_key) throw new Error('Missing plan or section.');
    if (!i.url) throw new Error('Enter a viewer link.');
    return {
      plan_id: String(i.plan_id),
      section_key: String(i.section_key).slice(0, 64),
      url: String(i.url).slice(0, 2000),
      label: i.label ? String(i.label).slice(0, 200) : null,
      aspect: i.aspect ? String(i.aspect).slice(0, 16) : '16/9',
      mask_corners: Array.isArray(i.mask_corners)
        ? i.mask_corners.map(String).filter((m) => MASK_POSITIONS.includes(m))
        : ['top-right'],
    } satisfies SavePlanEmbedInput;
  })
  .handler(async ({ data, context }) => {
    const { checkEmbedUrl } = await import('@/lib/plan-embed.server');
    const check = checkEmbedUrl(data.url);
    if (!check.ok) throw new Error(check.error || 'Invalid link.');

    // Admin gate is enforced by RLS on plan_embeds (admins only).
    const { error } = await context.supabase
      .from('plan_embeds' as any)
      .upsert(
        {
          plan_id: data.plan_id,
          section_key: data.section_key,
          url: check.normalized,
          label: data.label,
          aspect: data.aspect,
          mask_corners: data.mask_corners,
          created_by: context.userId,
        } as any,
        { onConflict: 'plan_id,section_key' },
      );
    if (error) throw new Error('Only platform admins can set the viewer link.');
    return { ok: true } as const;
  });

/** Admin-only: read back the stored URL so it can be edited. */
export const getPlanEmbedUrl = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => {
    const i = (d ?? {}) as { plan_id?: string; section_key?: string };
    if (!i.plan_id || !i.section_key) throw new Error('Missing plan or section.');
    return { plan_id: String(i.plan_id), section_key: String(i.section_key) };
  })
  .handler(async ({ data, context }) => {
    const { data: row } = await context.supabase
      .from('plan_embeds' as any)
      .select('url, label, aspect, mask_corners')
      .eq('plan_id', data.plan_id)
      .eq('section_key', data.section_key)
      .maybeSingle();
    return (row as any) ?? null;
  });

/**
 * Signed-in viewers: mint an opaque `/pv/<token>` source for an embed section.
 * Plan access is re-checked with the caller's own credentials (RLS).
 */
export const mintPlanEmbedSource = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => {
    const i = (d ?? {}) as { plan_id?: string; section_key?: string };
    if (!i.plan_id || !i.section_key) throw new Error('Missing plan or section.');
    return { plan_id: String(i.plan_id), section_key: String(i.section_key) };
  })
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc('can_access_plan_by_id', {
      _user_id: context.userId,
      _plan_id: data.plan_id,
    } as any);
    if (!allowed) throw new Error('You do not have access to this plan.');

    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: embed } = await (supabaseAdmin as any)
      .from('plan_embeds')
      .select('id, aspect, mask_corners, label')
      .eq('plan_id', data.plan_id)
      .eq('section_key', data.section_key)
      .maybeSingle();
    if (!embed) return { src: null } as any;

    const { mintEmbedToken } = await import('@/lib/plan-embed.server');
    const token = await mintEmbedToken(embed.id, { userId: context.userId });
    return {
      src: `/pv/${token}`,
      aspect: embed.aspect || '16/9',
      mask_corners: embed.mask_corners || ['top-right'],
      label: embed.label || null,
    } as any;
  });
