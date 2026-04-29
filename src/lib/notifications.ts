import { supabase } from '@/integrations/supabase/client';

interface NotificationParams {
  userId?: string;
  eventType: string;
  placeholders: Record<string, string>;
  link?: string;
  patientId?: string;
}

// Map notification event types to transactional email template names
const EMAIL_TEMPLATE_MAP: Record<string, string> = {
  case_submitted: 'case-submitted',
  case_converted: 'case-converted',
  plan_published: 'plan-published',
  invoice_created: 'invoice-created',
  payment_recorded: 'payment-recorded',
  new_remark: 'new-remark',
  new_message: 'new-message',
  welcome_user: 'welcome-user',
  appointment_requested: 'notification-test',
  appointment_confirmed: 'appointment-confirmed',
  appointment_rejected: 'appointment-rejected',
  kiosk_check_in: 'notification-test',
  aligner_change_confirmed: 'aligner-change-confirmed',
  aligner_change_backtracked: 'aligner-change-backtracked',
  aligner_change_fasttracked: 'aligner-change-fasttracked',
  progress_photo_uploaded: 'progress-photo-uploaded',
  plan_approved: 'plan-approved',
  plan_rejected: 'plan-rejected',
  consent_signed: 'consent-signed',
  dispatch_shipped: 'dispatch-shipped',
  low_stock_alert: 'low-stock-alert',
  'aligner_lot.production_due': 'notification-test',
  'aligner_lot.production_started': 'notification-test',
  'aligner_lot.ready_dispatch': 'notification-test',
  'aligner_lot.shipped': 'notification-test',
  'aligner_lot.delivered': 'notification-test',
  'aligner_lot.acknowledged': 'notification-test',
  'aligner_lot.handed_over': 'notification-test',
  'device_lot.created': 'notification-test',
  'device_lot.approval_requested': 'notification-test',
  'device_lot.approved': 'notification-test',
  'device_lot.shipped': 'notification-test',
  'device_lot.delivered': 'notification-test',
  'device_lot.handed_over': 'notification-test',
  'vendor_order.email_sent': 'notification-test',
  'vendor_order.acknowledged': 'notification-test',
  'vendor_order.shipped_by_vendor': 'notification-test',
  'vendor_order.received': 'notification-test',
  'vendor_order.cancelled': 'notification-test',
  'vendor_order.ack_overdue': 'notification-test',
  'vendor_order.eta_overdue': 'notification-test',
};

/**
 * Send notification to a specific user, or to all users linked to a patient/project.
 * Also triggers email if the template has is_email_enabled.
 *
 * If a patientId is provided AND no patient-role auth user is yet linked, the patient's
 * demographic email (patients.contact_email) is also emailed directly so that they are
 * notified before they sign up.
 */
export async function sendNotification({ userId, eventType, placeholders, link, patientId }: NotificationParams) {
  try {
    const { data: templates } = await supabase
      .from('notification_templates')
      .select('*')
      .eq('event_type', eventType)
      .limit(1);

    let titleTemplate = eventType;
    let bodyTemplate = 'An event has occurred.';
    let isEmailEnabled = false;

    if (templates && templates.length > 0) {
      const template = templates[0];
      titleTemplate = template.title_template;
      bodyTemplate = template.body_template;
      isEmailEnabled = template.is_email_enabled ?? false;
    }

    const applyPlaceholders = (text: string) => {
      let result = text;
      Object.entries(placeholders).forEach(([key, value]) => {
        const regex = new RegExp(`{{${key}}}`, 'g');
        result = result.replace(regex, value || '');
      });
      // Strip any unresolved placeholders so output is clean
      return result.replace(/\{\{[a-z_]+\}\}/gi, '').trim();
    };

    const recipientIds: string[] = [];
    let patientEmail: string | null = null;
    let patientName: string | null = null;
    let patientHasAuthUser = false;

    if (userId) recipientIds.push(userId);

    if (patientId) {
      const { data: patient } = await supabase
        .from('patients')
        .select('user_id, primary_user_id, secondary_user_id, contact_email, patient_name')
        .eq('id', patientId)
        .maybeSingle();

      if (patient) {
        patientEmail = patient.contact_email ?? null;
        patientName = patient.patient_name ?? null;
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
        patientHasAuthUser = true;
        patientAssignments
          .filter(a => !recipientIds.includes(a.user_id))
          .forEach(a => recipientIds.push(a.user_id));
      }
    }

    const uniqueRecipients = [...new Set(recipientIds)];
    const title = applyPlaceholders(titleTemplate);
    const body = applyPlaceholders(bodyTemplate);

    // 1. In-app + email per resolved recipient
    for (const recipientId of uniqueRecipients) {
      await supabase.from('notifications').insert({
        user_id: recipientId,
        title,
        body,
        is_read: false,
        link: link || '',
      });

      if (isEmailEnabled) {
        try {
          const { data: profile } = await supabase
            .from('profiles')
            .select('email, display_name')
            .eq('user_id', recipientId)
            .maybeSingle();

          if (profile?.email) {
            const templateName = EMAIL_TEMPLATE_MAP[eventType] || 'notification-test';
            await supabase.functions.invoke('send-transactional-email', {
              body: {
                templateName,
                recipientEmail: profile.email,
                idempotencyKey: `notif-${eventType}-${recipientId}-${Date.now()}`,
                templateData: {
                  title,
                  body,
                  event_type: eventType,
                  recipient_name: profile.display_name || '',
                  link: link || '',
                  patient_name: patientName || placeholders.patient_name || '',
                  ...placeholders,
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
    if (isEmailEnabled && patientId && !patientHasAuthUser && patientEmail) {
      try {
        const templateName = EMAIL_TEMPLATE_MAP[eventType] || 'notification-test';
        await supabase.functions.invoke('send-transactional-email', {
          body: {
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
              ...placeholders,
            },
          },
        });
      } catch {
        console.warn('Demographic email failed for patient', patientId);
      }
    }
  } catch (error) {
    console.error('Error sending notification:', error);
  }
}
