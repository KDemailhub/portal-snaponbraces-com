/**
 * plan-embed.server — hidden embedded viewer plumbing.
 *
 * The real third-party viewer URL lives in `plan_embeds` (admin-only RLS) and is
 * NEVER sent to a browser. Instead we mint a short-lived opaque token and the
 * iframe points at `/pv/<token>`, which redirects server-side. Viewers see only
 * an internal path in the DOM.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';

/** TTL for a minted viewer token (must outlive a long viewing session). */
export const EMBED_TOKEN_TTL_SECONDS = 60 * 60 * 6; // 6 h

/** Hosts that explicitly refuse framing (X-Frame-Options / frame-ancestors).
 *  Blocking them at save time avoids a permanently blank frame for viewers. */
export const EMBED_BLOCKED_HOSTS = ['viewer.smileinspector.io'];

export interface EmbedUrlCheck {
  ok: boolean;
  error?: string;
  normalized?: string;
}

/** Validate an embed URL: https only, no credentials, host not known-unframeable. */
export function checkEmbedUrl(raw: string): EmbedUrlCheck {
  const value = String(raw || '').trim();
  if (!value) return { ok: false, error: 'Enter a viewer link.' };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: 'That does not look like a valid link.' };
  }
  if (url.protocol !== 'https:') return { ok: false, error: 'Only https links can be embedded.' };
  if (url.username || url.password) return { ok: false, error: 'Links with a username or password are not allowed.' };
  const host = url.hostname.toLowerCase();
  if (EMBED_BLOCKED_HOSTS.includes(host)) {
    return {
      ok: false,
      error: `${host} blocks embedding, so the frame would stay blank. Use the patient-facing link instead.`,
    };
  }
  return { ok: true, normalized: url.toString() };
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += b.toString(36).padStart(2, '0');
  return out.slice(0, 48);
}

/** Mint an opaque `/pv/<token>` credential for one embed row. */
export async function mintEmbedToken(
  embedId: string,
  opts: { shareToken?: string | null; userId?: string | null } = {},
): Promise<string> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + EMBED_TOKEN_TTL_SECONDS * 1000).toISOString();
  const { error } = await (supabaseAdmin as any).from('plan_embed_tokens').insert({
    token,
    embed_id: embedId,
    expires_at: expiresAt,
    share_token: opts.shareToken ?? null,
    minted_for: opts.userId ?? null,
  });
  if (error) throw new Error('Could not open the viewer. Please try again.');
  return token;
}

/** Resolve a minted token back to the hidden URL, or null when invalid/expired. */
export async function resolveEmbedToken(token: string): Promise<string | null> {
  const clean = String(token || '').trim();
  if (!clean || clean.length > 64) return null;
  const { data } = await (supabaseAdmin as any)
    .from('plan_embed_tokens')
    .select('token, expires_at, embed_id, plan_embeds(url)')
    .eq('token', clean)
    .maybeSingle();
  if (!data) return null;
  if (new Date(data.expires_at).getTime() <= Date.now()) return null;
  const url: string | undefined = data.plan_embeds?.url;
  if (!url) return null;
  void (supabaseAdmin as any)
    .from('plan_embed_tokens')
    .update({ used_at: new Date().toISOString() })
    .eq('token', clean);
  return url;
}

/**
 * For public share payloads: replace every `embed` section's data with a minted
 * `/pv/<token>` source. The URL itself never leaves the server.
 */
export async function attachEmbedSources<T extends { section_type: string; data_json: any }>(
  sections: T[],
  planIdOf: (section: T) => string | null,
  shareToken: string | null,
): Promise<T[]> {
  const embedSections = sections.filter((s) => s.section_type === 'embed');
  if (embedSections.length === 0) return sections;

  const planIds = Array.from(new Set(embedSections.map(planIdOf).filter(Boolean))) as string[];
  if (planIds.length === 0) return sections;

  const { data: embeds } = await (supabaseAdmin as any)
    .from('plan_embeds')
    .select('id, plan_id, section_key, label, aspect, mask_corners')
    .in('plan_id', planIds);

  const byKey = new Map<string, any>();
  for (const e of embeds || []) byKey.set(`${e.plan_id}::${e.section_key}`, e);

  const out: T[] = [];
  for (const section of sections) {
    if (section.section_type !== 'embed') { out.push(section); continue; }
    const planId = planIdOf(section);
    const key = section.data_json?.embed_key;
    const embed = planId && key ? byKey.get(`${planId}::${key}`) : null;
    if (!embed) {
      out.push({ ...section, data_json: { ...(section.data_json || {}), embed_src: null } });
      continue;
    }
    let embedSrc: string | null = null;
    try {
      const token = await mintEmbedToken(embed.id, { shareToken });
      embedSrc = `/pv/${token}`;
    } catch { embedSrc = null; }
    out.push({
      ...section,
      data_json: {
        ...(section.data_json || {}),
        embed_src: embedSrc,
        aspect: embed.aspect || section.data_json?.aspect || '16/9',
        mask_corners: embed.mask_corners || section.data_json?.mask_corners || ['top-right'],
      },
    });
  }
  return out;
}
