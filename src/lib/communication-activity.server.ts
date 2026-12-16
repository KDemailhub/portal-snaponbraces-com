/**
 * Fan out one saved project-chat activity to people who can actually open it.
 * Direct messages and plan remarks keep their existing specialised senders.
 * Every email uses a stable message/recipient key and the shared recovery log.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';
import { SITE_URL } from '@/lib/email-templates/brand';
import { communicationActivityContent, communicationEmailKey } from '@/lib/communication-activity';

export interface CommunicationActivityNotificationInput {
  communicationId: string;
  skipUserIds?: string[];
}

interface CommunicationRow {
  id: string;
  case_id: string | null;
  sender_id: string | null;
  sender_name: string | null;
  content: string | null;
  message: string | null;
  subject: string | null;
  type: string | null;
  related_type: string | null;
  recipient_ids: unknown;
  attachments: unknown;
  is_deleted: boolean | null;
}

interface ProjectRow {
  id: string;
  patient_name: string | null;
  contact_email: string | null;
  user_id: string | null;
  primary_user_id: string | null;
  secondary_user_id: string | null;
  doctor_id: string | null;
  clinic_id: string | null;
  lab_id: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const admin = supabaseAdmin as any;

export async function handleCommunicationActivityNotification(input: CommunicationActivityNotificationInput) {
  const { data: raw, error: messageError } = await admin
    .from('communications')
    .select('id, case_id, sender_id, sender_name, content, message, subject, type, related_type, recipient_ids, attachments, is_deleted')
    .eq('id', input.communicationId)
    .maybeSingle();
  if (messageError) throw messageError;
  const message = raw as CommunicationRow | null;
  if (!message || message.is_deleted === true || message.related_type === 'direct' || !message.case_id) {
    return { notified: 0, emailed: 0, failed: 0, skipped: 'not_project_chat' };
  }

  const [{ data: rawProject, error: projectError }, { data: rawTemplate }] = await Promise.all([
    admin.from('patients')
      .select('id, patient_name, contact_email, user_id, primary_user_id, secondary_user_id, doctor_id, clinic_id, lab_id')
      .eq('id', message.case_id)
      .maybeSingle(),
    admin.from('notification_templates').select('*').eq('event_type', 'new_message').limit(1).maybeSingle(),
  ]);
  if (projectError) throw projectError;
  const project = rawProject as ProjectRow | null;
  if (!project) return { notified: 0, emailed: 0, failed: 0, skipped: 'project_not_found' };

  const settings = (rawTemplate || {}) as Record<string, unknown>;
  const emailEnabled = settings.is_email_enabled === true;
  const inAppEnabled = settings.is_inapp_enabled !== false;
  const relatedEnabled = settings.notify_related_parties !== false;
  const actorEnabled = settings.notify_actor === true;
  const internal = message.type === 'internal';
  const skipped = new Set(input.skipUserIds || []);
  const explicitRecipients = new Set<string>();
  if (Array.isArray(message.recipient_ids)) {
    for (const entry of message.recipient_ids) {
      if (typeof entry === 'string' && UUID.test(entry)) explicitRecipients.add(entry);
      else if (entry && typeof entry === 'object') {
        const userId = (entry as Record<string, unknown>).user_id;
        if (typeof userId === 'string' && UUID.test(userId)) explicitRecipients.add(userId);
      }
    }
  }

  const candidates = new Set<string>(internal ? [] : explicitRecipients);
  if (internal) explicitRecipients.forEach((id) => candidates.add(id));
  if (relatedEnabled) {
    [project.user_id, project.primary_user_id, project.secondary_user_id]
      .filter((id): id is string => !!id)
      .forEach((id) => candidates.add(id));
  }

  const entityIds = [project.doctor_id, project.clinic_id, project.lab_id].filter((id): id is string => !!id);
  const [assignmentResult, entityResult, adminResult] = await Promise.all([
    admin.from('user_assignments').select('user_id, expires_at').eq('assignment_type', 'patient').eq('assignment_value', project.id).limit(2000),
    entityIds.length
      ? admin.from('entity_users').select('user_id, entity_id').in('entity_id', entityIds).is('removed_at', null).limit(2000)
      : Promise.resolve({ data: [], error: null }),
    admin.from('user_roles').select('user_id').eq('role', 'admin').limit(500),
  ]);
  if (assignmentResult.error || entityResult.error || adminResult.error) throw new Error('Could not resolve chat recipients.');
  const now = Date.now();
  if (relatedEnabled) {
    for (const row of assignmentResult.data || []) {
      const active = !row.expires_at || Date.parse(row.expires_at) > now;
      if (active && row.user_id) candidates.add(row.user_id);
    }
    for (const row of entityResult.data || []) if (row.user_id) candidates.add(row.user_id);
  }

  const adminIds = new Set<string>((adminResult.data || []).map((row: { user_id: string }) => row.user_id));
  if (settings.notify_admins === true || internal) adminIds.forEach((id) => candidates.add(id));
  const configuredRoles = Array.isArray(settings.recipient_roles) ? settings.recipient_roles.filter((role): role is string => typeof role === 'string') : [];
  if (configuredRoles.length) {
    const { data: roleRows, error: roleError } = await admin.from('user_roles').select('user_id').in('role', configuredRoles).limit(5000);
    if (roleError) throw roleError;
    for (const row of roleRows || []) if (row.user_id) candidates.add(row.user_id);
  }
  if (actorEnabled && message.sender_id) candidates.add(message.sender_id);
  if (!actorEnabled && message.sender_id) candidates.delete(message.sender_id);
  skipped.forEach((id) => candidates.delete(id));

  const candidateIds = [...candidates].filter(Boolean);
  const { data: profiles, error: profileError } = candidateIds.length
    ? await admin.from('profiles').select('user_id, email, display_name').in('user_id', candidateIds).limit(5000)
    : { data: [], error: null };
  if (profileError) throw profileError;

  const allowed: Array<{ userId: string; email: string; name: string }> = [];
  for (const profile of profiles || []) {
    const userId = profile.user_id as string;
    const isAdmin = adminIds.has(userId);
    let permitted = isAdmin;
    if (!permitted) {
      const { data: access, error: accessError } = await admin.rpc('can_access_patient', { _user_id: userId, _patient_id: project.id });
      permitted = !accessError && access === true;
    }
    if (permitted && internal && !isAdmin) {
      const [{ data: canCreate }, { data: canEdit }] = await Promise.all([
        admin.rpc('has_permission', { _user: userId, _module: 'communications', _action: 'create', _resource: 'internal' }),
        admin.rpc('has_permission', { _user: userId, _module: 'communications', _action: 'edit', _resource: 'internal' }),
      ]);
      permitted = canCreate === true || canEdit === true;
    }
    if (!permitted) continue;
    allowed.push({
      userId,
      email: typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '',
      name: profile.display_name || '',
    });
  }

  const { paragraphs, preview, attachmentCount } = communicationActivityContent(message.content || message.message, message.attachments);
  const senderName = message.sender_name || allowed.find((person) => person.userId === message.sender_id)?.name || 'A team member';
  const projectName = project.patient_name || 'Project';
  const title = `New message — ${projectName}`;
  const link = `/patient/${project.id}`;
  if (inAppEnabled && allowed.length) {
    const { error: insertError } = await admin.from('notifications').insert(allowed.map((person) => ({
      user_id: person.userId,
      title,
      body: preview,
      link,
      is_read: false,
    })));
    if (insertError) throw insertError;
  }

  let emailed = 0;
  let failed = 0;
  const emailedAddresses = new Set<string>();
  const sendCopy = async (address: string, name: string, recipientKey: string) => {
    const email = address.trim().toLowerCase();
    if (!emailEnabled || !email || emailedAddresses.has(email)) return;
    emailedAddresses.add(email);
    try {
      const outcome = await handleSendTransactionalEmail({
        templateName: 'new-message',
        communicationId: message.id,
        recipientEmail: email,
        idempotencyKey: communicationEmailKey(message.id, recipientKey),
        templateData: {
          sender_name: senderName,
          recipient_name: name,
          subject: message.subject || projectName,
          message_paragraphs: paragraphs,
          message_preview: preview,
          link: `${SITE_URL}${link}`,
        },
      });
      if (outcome.success) emailed += 1;
      else failed += 1;
    } catch (error) {
      failed += 1;
      console.error('Project chat email failed', { communicationId: message.id, error: error instanceof Error ? error.message : String(error) });
    }
  };

  for (const person of allowed) await sendCopy(person.email, person.name, person.userId);

  // Login-less patient and linked records follow the existing New Message
  // settings. Internal notes never take either external-email path.
  if (!internal && relatedEnabled && !project.user_id && project.contact_email) {
    await sendCopy(project.contact_email, projectName, 'patient-contact');
  }
  if (!internal && relatedEnabled) {
    const linkedEntityIds = new Set<string>((entityResult.data || []).map((row: { entity_id: string }) => row.entity_id));
    for (const entityId of entityIds) {
      if (linkedEntityIds.has(entityId)) continue;
      const { data: entity, error: entityError } = await admin.from('settings_entities')
        .select('email, entity_name, contact_person').eq('id', entityId).maybeSingle();
      if (entityError) throw entityError;
      if (entity?.email) await sendCopy(entity.email, entity.contact_person || entity.entity_name || '', `entity-${entityId}`);
    }
  }

  return { notified: inAppEnabled ? allowed.length : 0, emailed, failed, attachmentCount };
}
