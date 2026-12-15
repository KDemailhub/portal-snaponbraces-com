/**
 * direct-message-email — emails a message to every recipient of a thread.
 *
 * Recipients can be of three kinds and all three are handled here:
 *   1. a person with a login          → their profile email
 *   2. a person registered but never signed in → still a profile row, same path
 *   3. a record with no login at all (vendor, clinic, doctor, lab, company)
 *      → the record's own contact address, or the addresses of logins attached
 *        to that record when it has any (preferredEntityEmailRoute).
 *
 * The email carries the message body as readable paragraphs and every
 * attachment as a token-checked link that signs afresh when opened. Files are never attached to the
 * mail itself — managed sending does not support attachments.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';
import { preferredEntityEmailRoute } from '@/lib/recipient-resolution';
import { SITE_URL } from '@/lib/email-templates/brand';
import { mintReplyToken, replyLinkFor } from '@/lib/message-reply.server';


export interface DirectMessageEmailInput {
  communicationId: string;
}

export interface DirectMessageEmailResult {
  attempted: number;
  sent: number;
  suppressed: number;
  skipped_no_email: number;
  not_configured: boolean;
}

export function validateDirectMessageEmail(data: unknown): DirectMessageEmailInput {
  const d = (data ?? {}) as Record<string, unknown>;
  const communicationId = typeof d.communicationId === 'string' ? d.communicationId : '';
  if (!communicationId) throw new Error('communicationId is required');
  return { communicationId };
}

/** Turn stored rich text into plain paragraphs an email client can render. */
export function htmlToParagraphs(html: string | null | undefined): string[] {
  if (!html) return [];
  const withBreaks = String(html)
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6])\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '• ')
    .replace(/<[^>]*>/g, '');
  const decoded = withBreaks
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  return decoded
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** Durable email links resolve and sign one authorized file on every click. */
export function buildReplyAttachmentLinks(
  raw: unknown,
  token: string,
  messageId: string,
  origin = SITE_URL,
): Array<{ name: string; url: string; size_label: string }> {
  const list = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
  if (!token) return [];
  return list.map((att, index) => {
    const size = typeof att.size === 'number' && att.size > 0
      ? `${(att.size / (1024 * 1024)).toFixed(att.size < 1024 * 1024 ? 2 : 1)} MB`
      : '';
    return {
      name: typeof att.name === 'string' ? att.name : 'Attachment',
      url: `${origin}/api/public/message-reply-attachment?token=${encodeURIComponent(token)}&messageId=${encodeURIComponent(messageId)}&index=${index}`,
      size_label: size,
    };
  });
}

interface ResolvedRecipient {
  email: string;
  name: string;
}

const isUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/**
 * Resolve every stored recipient entry to an address.
 * Entries are either a login id (uuid string) or an object describing a record
 * or a plain address: { kind: 'entity', id } | { email, name }.
 */
async function resolveRecipients(
  raw: unknown,
  senderId: string | null,
): Promise<{ recipients: ResolvedRecipient[]; skipped: number }> {
  const entries: unknown[] = Array.isArray(raw) ? raw : [];
  const loginIds: string[] = [];
  const entityIds: string[] = [];
  const plain: ResolvedRecipient[] = [];

  for (const entry of entries) {
    if (isUuid(entry)) {
      if (entry !== senderId) loginIds.push(entry);
      continue;
    }
    if (entry && typeof entry === 'object') {
      const o = entry as Record<string, unknown>;
      if (o.kind === 'entity' && isUuid(o.id)) { entityIds.push(o.id as string); continue; }
      if (isUuid(o.user_id)) { if (o.user_id !== senderId) loginIds.push(o.user_id as string); continue; }
      if (typeof o.email === 'string' && o.email.includes('@')) {
        plain.push({ email: o.email, name: typeof o.name === 'string' ? o.name : '' });
      }
    }
  }

  const byEmail = new Map<string, ResolvedRecipient>();
  let skipped = 0;

  if (loginIds.length > 0) {
    const unique = [...new Set(loginIds)];
    const { data } = await supabaseAdmin
      .from('profiles')
      .select('user_id, email, display_name')
      .in('user_id', unique);
    const nameById = new Map<string, string>();
    const resolved = new Set<string>();
    for (const p of data ?? []) {
      const row = p as { user_id: string; email: string | null; display_name: string | null };
      nameById.set(row.user_id, row.display_name || '');
      const email = row.email?.trim().toLowerCase();
      if (!email) continue;
      resolved.add(row.user_id);
      byEmail.set(email, { email, name: row.display_name || '' });
    }
    // A profile row can exist without an address (root admin, older rows) and
    // a person can be registered but never signed in — the sign-in address is
    // still on file, so fall back to it rather than dropping the recipient.
    for (const id of unique) {
      if (resolved.has(id)) continue;
      try {
        const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(id);
        const email = authUser?.user?.email?.trim().toLowerCase();
        if (email) {
          byEmail.set(email, { email, name: nameById.get(id) || '' });
          continue;
        }
      } catch { /* fall through to the skipped count */ }
      skipped++;
    }
  }


  for (const entityId of [...new Set(entityIds)]) {
    const { data: entity } = await supabaseAdmin
      .from('settings_entities')
      .select('email, entity_name, contact_person')
      .eq('id', entityId)
      .maybeSingle();
    const record = entity as { email: string | null; entity_name: string | null; contact_person: string | null } | null;

    const { data: links } = await supabaseAdmin
      .from('entity_users')
      .select('user_id')
      .eq('entity_id', entityId)
      .is('removed_at', null);
    const linkedIds = (links ?? []).map((l) => (l as { user_id: string }).user_id);
    let loginEmails: Array<string | null> = [];
    if (linkedIds.length > 0) {
      const { data: profs } = await supabaseAdmin
        .from('profiles')
        .select('email')
        .in('user_id', linkedIds);
      loginEmails = (profs ?? []).map((p) => (p as { email: string | null }).email);
    }

    const route = preferredEntityEmailRoute(loginEmails, record?.email);
    if (route.length === 0) { skipped++; continue; }
    const name = record?.contact_person || record?.entity_name || '';
    for (const email of route) byEmail.set(email, { email, name });
  }

  for (const p of plain) {
    const email = p.email.trim().toLowerCase();
    if (!byEmail.has(email)) byEmail.set(email, { email, name: p.name });
  }

  return { recipients: [...byEmail.values()], skipped };
}

export async function handleSendDirectMessageEmails(
  input: DirectMessageEmailInput,
): Promise<DirectMessageEmailResult> {
  const { data: comm, error } = await supabaseAdmin
    .from('communications')
    .select('id, sender_id, sender_name, subject, content, message, attachments, recipient_ids, case_id')
    .eq('id', input.communicationId)
    .maybeSingle();
  if (error) throw error;

  const result: DirectMessageEmailResult = {
    attempted: 0, sent: 0, suppressed: 0, skipped_no_email: 0, not_configured: false,
  };
  if (!comm) return result;

  const row = comm as {
    id: string; sender_id: string | null; sender_name: string | null;
    subject: string | null; content: string | null; message: string | null;
    attachments: unknown; recipient_ids: unknown; case_id: string | null;
  };

  // The sender also gets a copy of what they sent (no sender exclusion).
  const withSender = Array.isArray(row.recipient_ids) && row.sender_id
    ? [...(row.recipient_ids as unknown[]), row.sender_id]
    : row.recipient_ids;
  const { recipients, skipped } = await resolveRecipients(withSender, null);
  result.skipped_no_email = skipped;
  if (recipients.length === 0) return result;

  let senderName = row.sender_name || '';
  if (!senderName && row.sender_id) {
    const { data: sp } = await supabaseAdmin
      .from('profiles')
      .select('display_name, email')
      .eq('user_id', row.sender_id)
      .maybeSingle();
    const s = sp as { display_name: string | null; email: string | null } | null;
    senderName = s?.display_name || s?.email || '';
  }

  const paragraphs = htmlToParagraphs(row.content || row.message);
  const link = row.case_id ? `${SITE_URL}/patient/${row.case_id}` : `${SITE_URL}/messages`;

  for (const recipient of recipients) {
    result.attempted++;
    try {
      // A private reply code for this thread and this address only, so the
      // recipient can answer without signing in.
      let replyLink = '';
      let replyToken = '';
      try {
        const raw = await mintReplyToken({
          communicationId: row.id,
          subject: row.subject,
          caseId: row.case_id,
          recipientEmail: recipient.email,
          recipientName: recipient.name,
        });
        if (raw) { replyToken = raw; replyLink = replyLinkFor(raw); }
      } catch { /* the message email still goes out without a reply link */ }
      const attachments = buildReplyAttachmentLinks(row.attachments, replyToken, row.id);

      // Routed through the shared sender so every attempt lands in the app's
      // own delivery history alongside every other app email.
      const res = await handleSendTransactionalEmail({
        templateName: 'new-message',
        communicationId: row.id,
        recipientEmail: recipient.email,
        idempotencyKey: `direct-message-${row.id}-${recipient.email}`,
        templateData: {
          sender_name: senderName,
          recipient_name: recipient.name,
          subject: row.subject || '',
          message_paragraphs: paragraphs,
          message_preview: paragraphs.join(' ').slice(0, 300),
          attachments,
          link,
          reply_link: replyLink,
        },
      });

      if (res.success) result.sent++;
      else if (res.reason === 'email_not_configured') {
        // No verified sending address in this workspace — the message itself
        // still delivered in the app. Report it, never fail the send.
        result.not_configured = true;
        continue;
      } else result.suppressed++;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error('Direct message email failed', { communicationId: row.id, message });
    }
  }


  return result;
}
