import type { Json } from '@/integrations/supabase/types';
/** Client-safe recovery rules. A send accepted by the service is not inbox delivery. */
export interface EmailRecoveryMeta {
  version: 1;
  key: string;
  templateData?: Record<string, Json | undefined>;
  communicationId?: string;
  retrySafe?: boolean;
  recoveryState?: string;
  retryAfter?: string;
  attempts: number;
  lastAttemptAt: string;
  dismissedBy?: string;
  dismissedAt?: string;
}
export interface EmailRecoveryRow {
  id: string;
  template_name: string;
  recipient_email: string;
  status: string;
  error_message: string | null;
  created_at: string;
  metadata: Json;
}
export function recoveryMeta(value: unknown): EmailRecoveryMeta | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as EmailRecoveryMeta;
  return v.version === 1 && typeof v.key === 'string' && !!v.key ? v : null;
}
export function canRetryEmail(row: EmailRecoveryRow, now = Date.now()): boolean {
  const m = recoveryMeta(row.metadata);
  return row.status === 'failed' && !!m?.retrySafe && !!m.templateData &&
    (!m.retryAfter || new Date(m.retryAfter).getTime() <= now);
}
export function emailFailureReason(error: string | null): string {
  const e = (error || '').toLowerCase();
  if (/api_key|not registered|not configured/.test(e)) return 'Email sending access needs attention. Publish the latest app and check email settings.';
  if (/domain|sender|emails_disabled|emails disabled/.test(e)) return 'The sending domain or email settings need attention. Check More → Emails.';
  if (/429|rate.limit/.test(e)) return 'The email service is limiting sends. Wait before trying again.';
  if (/bounce|suppressed|complaint|unsubscribe/.test(e)) return 'This address cannot receive app emails. Do not resend until the address or consent is resolved.';
  return 'Email sending failed. Review the details before resending.';
}
export function retryBlockedReason(row: EmailRecoveryRow): string {
  if (row.status === 'sent') return 'Accepted for sending — do not resend.';
  if (row.status === 'suppressed' || row.status === 'bounced' || row.status === 'complained') return 'Blocked address — resending is not allowed.';
  const m = recoveryMeta(row.metadata);
  if (!m?.templateData) return 'Older record or access email: no safe resend information. Review only.';
  if (!m.retrySafe) return 'Sending outcome uncertain. Check More → Emails before taking any further action.';
  return 'Wait until the email service permits another attempt.';
}
export function isSafeEmailRejection(error: unknown): boolean {
  const e = error as { status?: number; code?: string; message?: string };
  return (typeof e?.status === 'number' && e.status >= 400 && e.status < 500) ||
    /LOVABLE_API_KEY is not configured|not registered for this project|domain_not_verified|emails_disabled|no_matching_sender/.test(e?.message || '');
}

export function canDismissEmail(row: EmailRecoveryRow, now = Date.now()): boolean {
  if (!['sending','retrying','pending'].includes(row.status)) return row.status !== 'sent' && row.status !== 'dismissed';
  const started = Date.parse(recoveryMeta(row.metadata)?.lastAttemptAt || row.created_at);
  // An abandoned unknown outcome can be dismissed, never retried.
  return Number.isFinite(started) && now - started >= 10 * 60 * 1000;
}

export function updateEmailSelection(
  selected: string[],
  pageIds: string[],
  anchorId: string | null,
  targetId: string | null,
  checked: boolean,
): string[] {
  if (!targetId) return checked ? [...pageIds] : [];
  const next = new Set(selected);
  const anchorIndex = anchorId ? pageIds.indexOf(anchorId) : -1;
  const targetIndex = pageIds.indexOf(targetId);
  const ids = anchorIndex >= 0 && targetIndex >= 0
    ? pageIds.slice(Math.min(anchorIndex, targetIndex), Math.max(anchorIndex, targetIndex) + 1)
    : [targetId];
  ids.forEach((id) => { if (checked) next.add(id); else next.delete(id); });
  return pageIds.filter((id) => next.has(id));
}

export function recoveryRow(row: EmailRecoveryRow): EmailRecoveryRow {
  const state = recoveryMeta(row.metadata)?.recoveryState ||
    (row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata) ? row.metadata['recoveryState'] : null);
  return { ...row, status: typeof state === 'string' && state === 'dismissed' ? state :
    row.status === 'pending' && typeof state === 'string' ? state : row.status };
}
