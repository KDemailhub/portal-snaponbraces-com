import { supabase } from '@/integrations/supabase/client';
import { sendTransactionalEmail } from '@/lib/send-transactional-email.functions';

interface NotificationParams {
  userId?: string;
  eventType: string;
  placeholders: Record<string, string>;
  link?: string;
  patientId?: string;
  /** Optional override — when caller knows the actor (the user who triggered
   *  the event), pass them here so the template's "Notify actor" toggle works. */
  actorUserId?: string;
}

// Map notification event types to transactional email template names
const EMAIL_TEMPLATE_MAP: Record<string, string> = {
  // Cases
  case_submitted: 'case-submitted',
  case_converted: 'case-converted',
  'case_request.submitted': 'case-submitted',
  'case_request.converted': 'case-converted',
  case_accepted: 'event-update',
  case_rejected: 'event-update',
  case_completed: 'event-update',
  case_on_hold: 'event-update',
  // Plans
  plan_published: 'plan-published',
  'plan.published': 'plan-published',
  plan_approved: 'plan-approved',
  plan_rejected: 'plan-rejected',
  'treatment_plan.approved': 'treatment-plan-status',
  'treatment_plan.completed': 'treatment-plan-status',
  'treatment_plan_option.executed': 'treatment-plan-status',
  // Billing
  invoice_created: 'invoice-created',
  'invoice.created': 'invoice-created',
  invoice_sent: 'invoice-created',
  'invoice.paid': 'payment-recorded',
  payment_recorded: 'payment-recorded',
  payment_received: 'payment-recorded',
  'invoice.sent': 'invoice-created',
  'invoice.updated': 'event-update',
  // Estimates
  'estimate.sent': 'event-update',
  'estimate.approved': 'event-update',
  'estimate.rejected': 'event-update',
  'estimate.created': 'event-update',
  // Messaging / annotations
  new_remark: 'new-remark',
  new_message: 'new-message',
  mention: 'new-message',
  // Account
  welcome_user: 'welcome-user',
  password_reset: 'event-update',
  role_granted: 'role-granted',
  'user.role_assigned': 'role-granted',
  // Appointments
  appointment_requested: 'appointment-requested',
  appointment_confirmed: 'appointment-confirmed',
  appointment_rejected: 'appointment-rejected',
  appointment_cancelled: 'appointment-cancelled',
  'appointment.cancelled': 'appointment-cancelled',
  appointment_created: 'appointment-requested',
  'appointment.rescheduled': 'appointment-rescheduled',
  appointment_rescheduled: 'appointment-rescheduled',
  'appointment.checked_in': 'event-update',
  'appointment.completed': 'event-update',
  'appointment.no_show': 'event-update',
  kiosk_check_in: 'event-update',
  patient_checked_in: 'event-update',
  // Aligners
  aligner_change_confirmed: 'aligner-change-confirmed',
  aligner_change_backtracked: 'aligner-change-backtracked',
  aligner_change_fasttracked: 'aligner-change-fasttracked',
  'aligner.change_overdue': 'event-update',
  aligner_team_update: 'event-update',
  // Treatment plan lifecycle
  plan_finalized: 'plan-approved',
  // System / ops
  critical_event: 'event-update',
  // Clinical
  progress_photo_uploaded: 'progress-photo-uploaded',
  capture_attached: 'event-update',
  consent_signed: 'consent-signed',
  // Shipping
  dispatch_shipped: 'dispatch-shipped',
  'shipment.created': 'event-update',
  'shipment.delivered': 'dispatch-shipped',
  // Production
  stage_backward: 'event-update',
  // Hand-overs (delegation)
  'delegation.assigned': 'event-update',
  'delegation.updated': 'event-update',
  'delegation.declined': 'event-update',
  'invoice.deleted': 'event-update',
  plan_unfinalized: 'event-update',
  'production.stage_changed': 'event-update',
  'job.stage_changed': 'event-update',
  // Inventory
  low_stock_alert: 'low-stock-alert',
  'inventory.low_stock': 'low-stock-alert',
  // Purchase requests (materials/consumables — approval gated)
  'purchase_request.submitted': 'event-update',
  'purchase_request.approved': 'event-update',
  'purchase_request.rejected': 'event-update',
  'purchase_request.changes_requested': 'event-update',
  'purchase_request.received': 'event-update',
  // Universal lot lifecycle
  'aligner_lot.production_due': 'lot-status-update',
  'aligner_lot.production_started': 'lot-status-update',
  'aligner_lot.ready_dispatch': 'lot-status-update',
  'aligner_lot.shipped': 'lot-status-update',
  'aligner_lot.delivered': 'lot-status-update',
  'aligner_lot.acknowledged': 'lot-status-update',
  'aligner_lot.handed_over': 'lot-status-update',
  'device_lot.created': 'lot-status-update',
  'device_lot.approval_requested': 'lot-status-update',
  'device_lot.approved': 'lot-status-update',
  'device_lot.shipped': 'lot-status-update',
  'device_lot.delivered': 'lot-status-update',
  'device_lot.handed_over': 'lot-status-update',
  // Vendor orders
  'vendor_order.email_sent': 'vendor-order-update',
  'vendor_order.acknowledged': 'vendor-order-update',
  'vendor_order.shipped_by_vendor': 'vendor-order-update',
  'vendor_order.received': 'vendor-order-update',
  'vendor_order.cancelled': 'vendor-order-update',
  'vendor_order.ack_overdue': 'vendor-order-update',
  'vendor_order.eta_overdue': 'vendor-order-update',
};

/**
 * Send notification to a specific user, or to all users linked to a patient/project.
 * Also triggers email if the template has is_email_enabled.
 *
 * If a patientId is provided AND no patient-role auth user is yet linked, the patient's
 * demographic email (patients.contact_email) is also emailed directly so that they are
 * notified before they sign up.
 */
export async function sendNotification({ userId, eventType, placeholders, link, patientId, actorUserId }: NotificationParams) {
  try {
    const resolvedPlaceholders = { ...placeholders };
    let { data: templates } = await supabase
      .from('notification_templates')
      .select('*')
      .eq('event_type', eventType)
      .limit(1);

    // Key reconciliation: historic dot-vs-underscore duplicates are recorded in
    // notification_event_aliases. If the caller used a key with no template,
    // fall back to its canonical twin instead of sending a generic message.
    if (!templates || templates.length === 0) {
      const { data: alias } = await supabase
        .from('notification_event_aliases')
        .select('canonical')
        .eq('alias', eventType)
        .maybeSingle();
      const canonical = (alias as { canonical?: string } | null)?.canonical;
      if (canonical && canonical !== eventType) {
        const retry = await supabase
          .from('notification_templates')
          .select('*')
          .eq('event_type', canonical)
          .limit(1);
        templates = retry.data;
      }
    }

    let titleTemplate = eventType;
    let bodyTemplate = 'An event has occurred.';
    let isEmailEnabled = false;
    let isInappEnabled = true;
    // Routing defaults: related parties on, admins off, actor off, no extra roles.
    let notifyRelatedParties = true;
    let notifyAdmins = false;
    let notifyActor = false;
    let recipientRoles: string[] = [];

    if (templates && templates.length > 0) {
      const template = templates[0];
      titleTemplate = template.title_template;
      bodyTemplate = template.body_template;
      isEmailEnabled = template.is_email_enabled ?? false;
      isInappEnabled = (template as any).is_inapp_enabled ?? true;
      notifyRelatedParties = (template as any).notify_related_parties ?? true;
      notifyAdmins = (template as any).notify_admins ?? false;
      notifyActor = (template as any).notify_actor ?? false;
      const rr = (template as any).recipient_roles;
      if (Array.isArray(rr)) recipientRoles = rr.map((r: any) => String(r)).filter(Boolean);
    }

    const applyPlaceholders = (text: string) => {
      let result = text;
      Object.entries(resolvedPlaceholders).forEach(([key, value]) => {
        const v = value ?? '';
        // Support both {{key}} and {key} placeholder styles.
        result = result.replace(new RegExp(`{{${key}}}`, 'g'), v);
        result = result.replace(new RegExp(`(?<!\\{)\\{${key}\\}(?!\\})`, 'g'), v);
      });
      // Strip any unresolved placeholders so users never see raw tokens.
      return result
        .replace(/\{\{[a-z_]+\}\}/gi, '')
        .replace(/\{[a-z_]+\}/gi, '')
        .replace(/\s{2,}/g, ' ')
        .replace(/\s+([—:·,.])/g, '$1')
        .replace(/([—:·,.])\s*$/g, '')
        .trim();
    };

    const recipientIds: string[] = [];
    let patientEmail: string | null = null;
    let patientName: string | null = null;
    let patientHasAuthUser = false;
    let doctorEntityId: string | null = null;
    let clinicEntityId: string | null = null;

    // Explicit per-call userId: caller knows exactly who should be notified.
    // This is preserved regardless of routing (specific overrides general).
    if (userId) recipientIds.push(userId);

    // Related parties (patient + linked auth + assigned coordinators) only when
    // the template opts in. Demographic email fallback follows the same toggle.
    if (patientId && notifyRelatedParties) {
      const { data: patient } = await supabase
        .from('patients')
        .select('user_id, primary_user_id, secondary_user_id, contact_email, patient_name, doctor_id, clinic_id')
        .eq('id', patientId)
        .maybeSingle();

      if (patient) {
        patientEmail = patient.contact_email ?? null;
        patientName = patient.patient_name ?? null;
        doctorEntityId = patient.doctor_id ?? null;
        clinicEntityId = patient.clinic_id ?? null;
        // The PATIENT specifically has a login only when patients.user_id is set.
        // primary/secondary_user_id and assignment rows are STAFF links — treating
        // those as "patient has a login" silently suppressed the demographic email
        // the moment a coordinator was assigned to the case.
        patientHasAuthUser = !!patient.user_id;
        if (patientName && !resolvedPlaceholders.patient_name) {
          resolvedPlaceholders.patient_name = patientName;
        }
        [patient.user_id, patient.primary_user_id, patient.secondary_user_id]
          .filter((id): id is string => !!id && !recipientIds.includes(id))
          .forEach(id => recipientIds.push(id));
      }

      const { data: patientAssignments } = await supabase
        .from('user_assignments')
        .select('user_id')
        .eq('assignment_type', 'patient')
        .eq('assignment_value', patientId);

      if (patientAssignments && patientAssignments.length > 0) {
        patientAssignments
          .filter(a => !recipientIds.includes(a.user_id))
          .forEach(a => recipientIds.push(a.user_id));
      }
    }

    // Fan out to admins / role-scoped recipients only when the template opts in.
    const wantedRoles = new Set<string>();
    if (notifyAdmins) wantedRoles.add('admin');
    recipientRoles.forEach((r) => wantedRoles.add(r));
    if (wantedRoles.size > 0) {
      const { data: rolesRows } = await supabase
        .from('user_roles')
        .select('user_id, role')
        .in('role', Array.from(wantedRoles) as any);
      (rolesRows || []).forEach((r: any) => {
        if (r?.user_id && !recipientIds.includes(r.user_id)) recipientIds.push(r.user_id);
      });
    }

    // The person who triggered the event: explicit, else the signed-in user.
    let actorId = actorUserId ?? null;
    if (!actorId) {
      try {
        const { data: s } = await supabase.auth.getSession();
        actorId = s.session?.user?.id ?? null;
      } catch { /* no session */ }
    }
    // Include the actor (a copy of their own action) only when the template asks.
    if (notifyActor && actorId) recipientIds.push(actorId);
    let finalRecipients = [...new Set(recipientIds)];
    if (actorId && !notifyActor) {
      finalRecipients = finalRecipients.filter((id) => id !== actorId);
    }

    // Email layouts read the message under their own field names.
    const fullText = resolvedPlaceholders.message_text || resolvedPlaceholders.remark_text || '';
    if (fullText && !resolvedPlaceholders.message_paragraphs) {
      (resolvedPlaceholders as any).message_paragraphs = fullText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    }
    if (!resolvedPlaceholders.remark_by && resolvedPlaceholders.user_name) resolvedPlaceholders.remark_by = resolvedPlaceholders.user_name;

    const uniqueRecipients = finalRecipients;
    let title = applyPlaceholders(titleTemplate);
    let body = applyPlaceholders(bodyTemplate);

    if (eventType.startsWith('appointment')) {
      const appointmentPatient = resolvedPlaceholders.patient_name?.trim();
      if (appointmentPatient && title.toLowerCase().includes('appointment') && !title.toLowerCase().includes(appointmentPatient.toLowerCase())) {
        title = `${title} — ${appointmentPatient}`;
      }
      if (!body) {
        if (eventType.includes('rescheduled') && (resolvedPlaceholders.old_date || resolvedPlaceholders.new_date)) {
          body = [
            `Moved from ${resolvedPlaceholders.old_date || 'previous slot'} to ${resolvedPlaceholders.new_date || 'new slot'}`,
            resolvedPlaceholders.time,
          ].filter(Boolean).join(' · ');
        } else {
          body = [
            resolvedPlaceholders.date,
            resolvedPlaceholders.time,
            resolvedPlaceholders.type,
            resolvedPlaceholders.duration ? `${resolvedPlaceholders.duration} min` : '',
          ].filter(Boolean).join(' · ');
        }
      }
    }

    // 1. In-app + email per resolved recipient
    for (const recipientId of uniqueRecipients) {
      if (isInappEnabled) {
        await supabase.from('notifications').insert({
          user_id: recipientId,
          title,
          body,
          is_read: false,
          link: link || '',
        });
      }

      if (isEmailEnabled) {
        try {
          const { data: profile } = await supabase
            .from('profiles')
            .select('email, display_name')
            .eq('user_id', recipientId)
            .maybeSingle();

          if (profile?.email) {
            const templateName = EMAIL_TEMPLATE_MAP[eventType] || 'event-update';
            await sendTransactionalEmail({
              data: {
                templateName,
                recipientEmail: profile.email,
                idempotencyKey: `notif-${eventType}-${recipientId}-${Date.now()}`,
                templateData: {
                  title,
                  body,
                  event_type: eventType,
                  recipient_name: profile.display_name || '',
                  link: link || '',
                  patient_name: patientName || resolvedPlaceholders.patient_name || '',
                  ...resolvedPlaceholders,
                },
              },
            });
          }
        } catch {
          console.warn('Email notification failed for', recipientId);
        }
      }
    }

    // 2. Demographic-email fallback — patient has no linked auth user yet but we have an email
    if (isEmailEnabled && notifyRelatedParties && patientId && !patientHasAuthUser && patientEmail) {
      try {
        const templateName = EMAIL_TEMPLATE_MAP[eventType] || 'event-update';
        await sendTransactionalEmail({
          data: {
            templateName,
            recipientEmail: patientEmail,
            idempotencyKey: `notif-demographic-${eventType}-${patientId}-${Date.now()}`,
            templateData: {
              title,
              body,
              event_type: eventType,
              recipient_name: patientName || '',
              link: link || '',
              patient_name: patientName || '',
              ...resolvedPlaceholders,
            },
          },
        });
      } catch {
        console.warn('Demographic email failed for patient', patientId);
      }
    }

    // 3. External-party fallback — the referring doctor and the clinic contact are
    //    frequently login-less. They have no profile row, so the recipient loop
    //    above can never reach them; email their entity contact address directly
    //    when no login is attached to that entity.
    if (isEmailEnabled && notifyRelatedParties) {
      const externalEntityIds = [doctorEntityId, clinicEntityId].filter(
        (id): id is string => !!id,
      );
      for (const entityId of externalEntityIds) {
        try {
          const { data: entity } = await supabase
            .from('settings_entities')
            .select('email, entity_name, entity_type, contact_person')
            .eq('id', entityId)
            .maybeSingle();
          if (!entity?.email) continue;

          // Skip when this entity already has a login: that person is reached
          // through the normal in-app + profile-email path.
          const { data: entityLogins } = await supabase
            .from('entity_users')
            .select('user_id')
            .eq('entity_id', entityId)
            .is('removed_at', null)
            .limit(1);
          if (entityLogins && entityLogins.length > 0) continue;

          const templateName = EMAIL_TEMPLATE_MAP[eventType] || 'event-update';
          await sendTransactionalEmail({
            data: {
              templateName,
              recipientEmail: entity.email,
              idempotencyKey: `notif-entity-${eventType}-${entityId}-${Date.now()}`,
              templateData: {
                title,
                body,
                event_type: eventType,
                recipient_name: entity.contact_person || entity.entity_name || '',
                link: link || '',
                patient_name: patientName || resolvedPlaceholders.patient_name || '',
                ...resolvedPlaceholders,
              },
            },
          });
        } catch {
          console.warn('External-party email failed for entity', entityId);
        }
      }
    }
  } catch (error) {
    console.error('Error sending notification:', error);
  }
}
