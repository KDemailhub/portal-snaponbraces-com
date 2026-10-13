/**
 * request-notify — one fan-out for case requests and shop orders.
 * Creator gets an acknowledgement; their organisation owner(s) and every app
 * admin get an alert. In-app notification + one email per recipient.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';

export interface RequestNotice {
  kind: 'case' | 'order' | 'item_request';
  creatorId: string;
  aggregateId: string;
  requestName: string;
  /** Project (= patient) name; shown before the request name. */
  projectName?: string;
  isExistingProject?: boolean;
  reference?: string | null;
  summary?: string;
  creatorLink: string;
  staffLink: string;
}

import { SITE_URL } from '@/lib/email-templates/brand';
const ORIGIN = SITE_URL;

export async function notifyRequestParties(n: RequestNotice) {
  const admin = supabaseAdmin;
  const { data: mine } = await admin.from('entity_users').select('org_id').eq('user_id', n.creatorId).is('removed_at', null).limit(200);
  const orgIds = [...new Set((mine ?? []).map((r) => r.org_id).filter(Boolean))] as string[];
  const owners = orgIds.length
    ? ((await admin.from('entity_users').select('user_id').in('org_id', orgIds).eq('role', 'owner').is('removed_at', null).limit(500)).data ?? []).map((r) => r.user_id as string)
    : [];
  // Coordinators are alerted only within the creator's own organisation(s) — never cross-tenant.
  let coordinators: string[] = [];
  if (orgIds.length) {
    const members = ((await admin.from('entity_users').select('user_id').in('org_id', orgIds).is('removed_at', null).limit(2000)).data ?? []).map((r) => r.user_id as string);
    if (members.length) {
      coordinators = ((await admin.from('user_roles').select('user_id').eq('role', 'coordinator').in('user_id', members).limit(2000)).data ?? []).map((r) => r.user_id as string);
    }
  }
  const admins = ((await admin.from('user_roles').select('user_id').eq('role', 'admin').limit(500)).data ?? []).map((r) => r.user_id as string);
  let orgName = '';
  if (orgIds.length) {
    const { data: org } = await admin.from('organisations').select('name').eq('id', orgIds[0]).maybeSingle();
    orgName = (org as { name?: string } | null)?.name ?? '';
  }

  const audience = new Map<string, 'creator' | 'owner' | 'admin'>();
  audience.set(n.creatorId, 'creator');
  owners.forEach((u) => { if (u && !audience.has(u)) audience.set(u, 'owner'); });
  coordinators.forEach((u) => { if (u && !audience.has(u)) audience.set(u, 'owner'); });
  admins.forEach((u) => { if (u && !audience.has(u)) audience.set(u, 'admin'); });

  const ids = [...audience.keys()];
  const { data: profs } = await admin.from('profiles').select('user_id, email, display_name').in('user_id', ids).limit(5000);
  const byId = new Map((profs ?? []).map((p: any) => [p.user_id as string, p]));
  const creatorName = byId.get(n.creatorId)?.display_name || byId.get(n.creatorId)?.email || 'A user';
  const what = n.kind === 'order' ? 'order' : n.kind === 'item_request' ? 'item request' : (n.isExistingProject ? 'work request' : 'case request');
  const label = n.projectName ? `${n.projectName} — ${n.requestName}` : n.requestName;

  const rows = ids.map((user_id) => {
    const a = audience.get(user_id)!;
    return {
      user_id,
      title: a === 'creator' ? `Your ${what} was received — ${label}` : `New ${what} — ${label}`,
      body: a === 'creator'
        ? `${n.reference ? `${n.reference}: ` : ''}we'll review it shortly.${n.summary ? ` ${n.summary}` : ''}`
        : `${creatorName}${orgName ? ` (${orgName})` : ''} submitted ${n.reference ?? 'it'}.${n.summary ? ` ${n.summary}` : ''}`,
      link: a === 'creator' ? n.creatorLink : n.staffLink,
    };
  });
  try { await admin.from('notifications').insert(rows); } catch (e) { console.warn('[request-notify.inapp]', e); }

  for (const user_id of ids) {
    const email = byId.get(user_id)?.email;
    if (!email) continue;
    const a = audience.get(user_id)!;
    try {
      await handleSendTransactionalEmail({
        templateName: 'request-update',
        recipientEmail: email,
        idempotencyKey: `request-update-${n.kind}-${n.aggregateId}-${user_id}`,
        templateData: {
          audience: a, kind: n.kind, project_name: n.projectName, existing_project: !!n.isExistingProject, request_name: n.requestName, reference: n.reference ?? undefined,
          submitted_by: creatorName, organisation: orgName, summary: n.summary,
          link: `${ORIGIN}${a === 'creator' ? n.creatorLink : n.staffLink}`,
        },
      });
    } catch (e) { console.warn('[request-notify.email]', user_id, e); }
  }
  return { recipients: ids.length };
}
