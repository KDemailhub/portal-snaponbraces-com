/**
 * message-reply — private reply-by-link for direct message emails.
 *
 * Every message email carries a one-off code tied to ONE thread and ONE
 * address we already emailed. The code opens a small page showing that thread
 * and nothing else, and can only add a reply to that same thread. There is no
 * inbound mail address anywhere, so nothing from outside can create a message.
 *
 * Guardrails, all enforced here:
 *   - only the hash of the code is stored, so a leaked row cannot be replayed
 *   - codes expire and can be revoked per thread
 *   - a code can only append to its own thread (never start one, never read
 *     another thread, project, invoice or person)
 *   - replies per code are capped, so a forwarded link cannot flood a thread
 */
import { createHash, randomBytes } from 'crypto';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { SITE_URL } from '@/lib/email-templates/brand';

/** Matches the attachment download links in the same email. */
export const REPLY_TOKEN_TTL_DAYS = 30;
const MAX_REPLIES_PER_TOKEN = 20;
const MAX_FILES = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const hashReplyToken = (raw: string) =>
  createHash('sha256').update(raw).digest('hex');

export interface MintReplyTokenArgs {
  communicationId: string;
  subject: string | null;
  caseId: string | null;
  recipientEmail: string;
  recipientName?: string | null;
}

/** Issue a working reply code for one recipient of one root conversation. */
export async function mintReplyToken(args: MintReplyTokenArgs): Promise<string | null> {
  const email = args.recipientEmail.trim().toLowerCase();
  if (!email) return null;

  // Every email gets its own working link. Older links remain valid until their
  // normal expiry, and every token points at the root conversation, not a subject.
  const { data: source } = await supabaseAdmin
    .from('communications')
    .select('id, related_id')
    .eq('id', args.communicationId)
    .maybeSingle();
  if (!source) return null;
  const rootId = (source as { related_id: string | null }).related_id || args.communicationId;

  // When the address belongs to a login, the reply is recorded against it.
  const { data: prof } = await supabaseAdmin
    .from('profiles')
    .select('user_id')
    .ilike('email', email)
    .maybeSingle();

  const raw = randomBytes(24).toString('base64url');
  const expires = new Date(Date.now() + REPLY_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  const { error } = await supabaseAdmin.from('message_reply_tokens').insert({
    communication_id: rootId,
    subject: args.subject,
    case_id: args.caseId,
    recipient_email: email,
    recipient_name: args.recipientName ?? null,
    user_id: (prof as { user_id?: string } | null)?.user_id ?? null,
    token_hash: hashReplyToken(raw),
    expires_at: expires.toISOString(),
  });
  if (error) {
    console.error('Reply link could not be issued', error.message);
    return null;
  }
  return raw;
}


export const replyLinkFor = (raw: string) => `${SITE_URL}/mr/${raw}`;

interface TokenRow {
  id: string;
  communication_id: string;
  subject: string | null;
  case_id: string | null;
  recipient_email: string;
  recipient_name: string | null;
  expires_at: string;
  revoked_at: string | null;
  use_count: number;
  /** Set when the address belongs to a login. */
  user_id: string | null;

}

async function loadToken(raw: string): Promise<TokenRow | null> {
  if (!raw || raw.length < 16) return null;
  const { data } = await supabaseAdmin
    .from('message_reply_tokens')
    .select('id, communication_id, subject, case_id, recipient_email, recipient_name, expires_at, revoked_at, use_count, user_id')
    .eq('token_hash', hashReplyToken(raw))
    .maybeSingle();
  const row = data as TokenRow | null;
  if (!row) return null;
  if (row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  return row;
}

export interface ReplyThreadMessage {
  id: string;
  from: string;
  body: string;
  created_at: string;
  attachments: Array<{ name: string; url: string }>;
  mine: boolean;
}

export interface ReplyThreadResult {
  ok: boolean;
  subject: string | null;
  recipient_email?: string;
  recipient_name?: string | null;
  messages: ReplyThreadMessage[];
  can_reply: boolean;
}

const stripHtml = (v: string | null | undefined) =>
  String(v ?? '')
    .replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .trim();

export function isInReplyThread(row: { id: string; related_id?: string | null }, rootId: string): boolean {
  return row.id === rootId || row.related_id === rootId;
}

interface SignedReplyAttachment { name: string; url: string; type: string; size: number }

async function signAttachment(att: Record<string, unknown>): Promise<SignedReplyAttachment | null> {
  const name = typeof att.name === 'string' ? att.name : 'Attachment';
  const type = typeof att.type === 'string' ? att.type : 'application/octet-stream';
  const size = typeof att.size === 'number' ? att.size : 0;
  const rawUrl = typeof att.url === 'string' ? att.url : '';
  const assetId = typeof att.asset_id === 'string' ? att.asset_id : null;
  let path = typeof att.storage_path === 'string' && att.storage_path ? att.storage_path : null;

  if (!path && assetId) {
    const { data: asset } = await supabaseAdmin.from('assets').select('file_url').eq('id', assetId).maybeSingle();
    const assetUrl = (asset as { file_url: string | null } | null)?.file_url || '';
    if (assetUrl && !/^https?:\/\//i.test(assetUrl)) path = assetUrl.replace(/^\/+/, '');
    else {
      const match = assetUrl.match(/\/object\/(?:public|sign)\/case-files\/([^?]+)/i);
      if (match) { try { path = decodeURIComponent(match[1]); } catch { path = match[1]; } }
    }
  }
  if (!path && rawUrl && !/^(?:blob|data):/i.test(rawUrl)) {
    if (!/^https?:\/\//i.test(rawUrl)) path = rawUrl.replace(/^\/+/, '');
    else {
      const match = rawUrl.match(/\/object\/(?:public|sign)\/case-files\/([^?]+)/i);
      if (match) { try { path = decodeURIComponent(match[1]); } catch { path = match[1]; } }
    }
  }
  if (path) {
    const { data } = await supabaseAdmin.storage.from('case-files').createSignedUrl(path, 60 * 60);
    return data?.signedUrl ? { name, url: data.signedUrl, type, size } : null;
  }
  // Only non-storage external links may pass through; expired case-files URLs
  // and bare paths never do.
  if (rawUrl && /^https?:\/\//i.test(rawUrl) && !/\/object\/(?:public|sign)\/case-files\//i.test(rawUrl)) {
    return { name, url: rawUrl, type, size };
  }
  return null;
}

async function signAttachments(raw: unknown): Promise<SignedReplyAttachment[]> {
  const list = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
  const out: SignedReplyAttachment[] = [];
  for (const att of list) {
    const signed = await signAttachment(att);
    if (signed) out.push(signed);
  }
  return out;
}

/** Resolve one attachment only after proving its message belongs to the token's root thread. */
export async function handleResolveReplyAttachment(rawToken: string, messageId: string, index: number) {
  const token = await loadToken(rawToken);
  if (!token) throw new Error('not_found');
  const { data: row } = await supabaseAdmin
    .from('communications')
    .select('id, related_id, related_type, is_deleted, attachments')
    .eq('id', messageId)
    .maybeSingle();
  if (!row || (row as any).related_type !== 'direct' || (row as any).is_deleted === true || !isInReplyThread(row as any, token.communication_id)) {
    throw new Error('not_found');
  }
  const list = Array.isArray((row as any).attachments) ? (row as any).attachments : [];
  if (!Number.isInteger(index) || index < 0 || index >= list.length) throw new Error('not_found');
  const signed = await signAttachment(list[index] as Record<string, unknown>);
  if (!signed) throw new Error('not_found');
  return signed;
}

/** Read the one thread this code belongs to. Never any other data. */
export async function resolveReplyThread(rawToken: string): Promise<ReplyThreadResult> {
  const token = await loadToken(rawToken);
  const denied: ReplyThreadResult = { ok: false, subject: null, messages: [], can_reply: false };
  if (!token) return denied;

  const columns = 'id, related_id, sender_id, sender_name, external_sender_email, content, message, created_at, attachments, subject, related_type, is_deleted';
  // Two explicit reads avoid grouped-query parser differences and make the
  // root boundary unambiguous: the root itself plus rows pointing to that root.
  const [rootResult, repliesResult] = await Promise.all([
    supabaseAdmin.from('communications').select(columns).eq('related_type', 'direct').eq('id', token.communication_id).maybeSingle(),
    supabaseAdmin.from('communications').select(columns).eq('related_type', 'direct').eq('related_id', token.communication_id).order('created_at', { ascending: true }).limit(199),
  ]);
  if (rootResult.error) throw rootResult.error;
  if (repliesResult.error) throw repliesResult.error;
  const data = [
    ...(rootResult.data ? [rootResult.data] : []),
    ...(repliesResult.data ?? []),
  ].sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)));
  const rows = ((data ?? []) as Array<{
    id: string; sender_id: string | null; sender_name: string | null;
    external_sender_email: string | null;
    content: string | null; message: string | null; created_at: string;
    attachments: unknown; is_deleted: boolean | null; related_id: string | null;
  }>).filter((r) => r.is_deleted !== true && isInReplyThread(r, token.communication_id));

  const senderIds = [...new Set(rows.map((r) => r.sender_id).filter(Boolean))] as string[];
  const nameById = new Map<string, string>();
  if (senderIds.length > 0) {
    const { data: profs } = await supabaseAdmin
      .from('profiles')
      .select('user_id, display_name')
      .in('user_id', senderIds);
    for (const p of profs ?? []) {
      const row = p as { user_id: string; display_name: string | null };
      nameById.set(row.user_id, row.display_name || 'Team');
    }
  }

  const messages: ReplyThreadMessage[] = [];
  for (const r of rows) {
    // A message that arrived by email keeps the outside person's own name even
    // though the row is owned by a login for record-keeping.
    const byEmail = !!r.external_sender_email;
    messages.push({
      id: r.id,
      from: byEmail
        ? (r.sender_name || r.external_sender_email || 'You')
        : (r.sender_id ? (nameById.get(r.sender_id) || 'Team') : (r.sender_name || 'Team')),
      body: stripHtml(r.content || r.message),
      created_at: r.created_at,
      attachments: await signAttachments(r.attachments),
      mine: byEmail
        ? (r.external_sender_email || '').toLowerCase() === token.recipient_email
        : !r.sender_id,
    });
  }


  return {
    ok: true,
    subject: token.subject,
    recipient_email: token.recipient_email,
    recipient_name: token.recipient_name,
    messages,
    can_reply: token.use_count < MAX_REPLIES_PER_TOKEN,
  };
}

export interface SubmitReplyInput {
  token: string;
  body: string;
  files?: Array<{ name: string; mime?: string; data_base64: string }>;
}

export interface SubmitReplyResult {
  ok: boolean;
  reason?: 'invalid' | 'rate_limited' | 'empty' | 'file_too_large';
}

export function validateSubmitReply(data: unknown): SubmitReplyInput {
  const d = (data ?? {}) as Record<string, unknown>;
  const token = typeof d.token === 'string' ? d.token : '';
  const body = typeof d.body === 'string' ? d.body.slice(0, 20000) : '';
  if (!token) throw new Error('token is required');
  const rawFiles = Array.isArray(d.files) ? d.files.slice(0, MAX_FILES) : [];
  const files = rawFiles
    .map((f) => (f ?? {}) as Record<string, unknown>)
    .filter((f) => typeof f.data_base64 === 'string')
    .map((f) => ({
      name: typeof f.name === 'string' ? f.name.slice(0, 200) : 'attachment',
      mime: typeof f.mime === 'string' ? f.mime : 'application/octet-stream',
      data_base64: f.data_base64 as string,
    }));
  return { token, body, files };
}

/** Append a reply to the code's own thread and email everyone else on it. */
export async function handleSubmitReply(input: SubmitReplyInput): Promise<SubmitReplyResult> {
  const token = await loadToken(input.token);
  if (!token) return { ok: false, reason: 'invalid' };
  if (token.use_count >= MAX_REPLIES_PER_TOKEN) return { ok: false, reason: 'rate_limited' };
  const body = input.body.trim();
  const files = input.files ?? [];
  if (!body && files.length === 0) return { ok: false, reason: 'empty' };

  // Store uploads under the thread so the app-side viewer and the outgoing
  // email both resolve them the same way as any other message attachment.
  const attachments: Array<Record<string, unknown>> = [];
  for (const f of files) {
    const bytes = Buffer.from(f.data_base64, 'base64');
    if (bytes.byteLength > MAX_FILE_BYTES) return { ok: false, reason: 'file_too_large' };
    const safe = f.name.replace(/[^A-Za-z0-9._-]/g, '_');
    const path = `message-replies/${token.communication_id}/${Date.now()}-${safe}`;
    const { error: upErr } = await supabaseAdmin.storage
      .from('case-files')
      .upload(path, bytes, { contentType: f.mime, upsert: false });
    if (upErr) {
      console.error('Reply upload failed', upErr.message);
      throw new Error('One or more files could not be uploaded. The reply was not sent.');
    }
    attachments.push({ name: f.name, storage_path: path, type: f.mime, size: bytes.byteLength, url: path });
  }

  // The reply carries the original thread's recipients so everyone else on it
  // (logins and records alike) receives their own copy.
  const { data: firstRow } = await supabaseAdmin
    .from('communications')
    .select('recipient_ids, sender_id, case_id, subject')
    .eq('id', token.communication_id)
    .maybeSingle();
  const first = firstRow as {
    recipient_ids: unknown; sender_id: string | null; case_id: string | null; subject: string | null;
  } | null;

  const existing = Array.isArray(first?.recipient_ids) ? (first!.recipient_ids as unknown[]) : [];
  const recipients = existing.filter((r) => {
    if (typeof r === 'string') return true;
    const o = (r ?? {}) as Record<string, unknown>;
    return String(o.email ?? '').toLowerCase() !== token.recipient_email;
  });
  if (first?.sender_id) recipients.push(first.sender_id);

  const senderLabel = token.recipient_name || token.recipient_email;
  // Every message must belong to a login. The replier has none, so the row is
  // owned by the thread's starter while the outside address and name carry the
  // real authorship for display.
  const ownerId = token.user_id || first?.sender_id;
  if (!ownerId) return { ok: false as const, reason: 'invalid' as const };
  const { data: inserted, error } = await supabaseAdmin
    .from('communications')
    .insert({
      case_id: first?.case_id ?? token.case_id ?? null,
      sender_id: ownerId,
      sender_name: senderLabel,
      external_sender_email: token.recipient_email,
      content: body,
      type: 'external',
      related_type: 'direct',
      related_id: token.communication_id,
      subject: token.subject ?? first?.subject ?? null,
      attachments: attachments as never,
      recipient_ids: recipients as never,
    })

    .select('id')
    .single();
  if (error) throw error;

  await supabaseAdmin
    .from('message_reply_tokens')
    .update({ use_count: token.use_count + 1, last_used_at: new Date().toISOString() })
    .eq('id', token.id);

  if (inserted?.id) {
    try {
      const { handleSendDirectMessageEmails } = await import('@/lib/direct-message-email.server');
      await handleSendDirectMessageEmails({ communicationId: (inserted as { id: string }).id });
    } catch (e) {
      // The reply is already in the app; a failed email copy must not lose it.
      console.error('Reply email fan-out failed', e instanceof Error ? e.message : String(e));
    }
  }

  return { ok: true };
}

/** Revoke every reply link for a thread. */
export async function revokeThreadReplyLinks(_subject: string | null, communicationId: string) {
  const { data: source } = await supabaseAdmin.from('communications').select('id, related_id').eq('id', communicationId).maybeSingle();
  const rootId = (source as { related_id: string | null } | null)?.related_id || communicationId;
  const now = new Date().toISOString();
  const q = supabaseAdmin.from('message_reply_tokens').update({ revoked_at: now }).is('revoked_at', null).eq('communication_id', rootId);
  const { error } = await q;
  if (error) throw error;
  return { ok: true };
}
