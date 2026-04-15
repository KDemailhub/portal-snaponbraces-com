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
  appointment_confirmed: 'notification-test',
  appointment_rejected: 'notification-test',
  kiosk_check_in: 'notification-test',
};

/**
 * Send notification to a specific user, or to all users linked to a patient/project.
 * Also triggers email if the template has is_email_enabled.
 */
export async function sendNotification({ userId, eventType, placeholders, link, patientId }: NotificationParams) {
  try {
    // Fetch template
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
      return result;
    };

    // Determine recipients
    const recipientIds: string[] = [];

    if (userId) {
      recipientIds.push(userId);
    }

    // If patientId provided, also notify all linked users (including patient-role users)
    if (patientId) {
      const { data: patient } = await supabase
        .from('patients')
        .select('user_id, primary_user_id, secondary_user_id')
        .eq('id', patientId)
        .maybeSingle();

      if (patient) {
        [patient.user_id, patient.primary_user_id, patient.secondary_user_id]
          .filter((id): id is string => !!id && !recipientIds.includes(id))
          .forEach(id => recipientIds.push(id));
      }

      // Also notify patient-role users linked via user_assignments
      const { data: patientAssignments } = await supabase
        .from('user_assignments')
        .select('user_id')
        .eq('assignment_type', 'patient')
        .eq('assignment_value', patientId);

      if (patientAssignments) {
        patientAssignments
          .filter(a => !recipientIds.includes(a.user_id))
          .forEach(a => recipientIds.push(a.user_id));
      }
    }

    // Deduplicate
    const uniqueRecipients = [...new Set(recipientIds)];

    // Send in-app notification to each recipient
    for (const recipientId of uniqueRecipients) {
      const title = applyPlaceholders(titleTemplate);
      const body = applyPlaceholders(bodyTemplate);

      await supabase.from('notifications').insert({
        user_id: recipientId,
        title,
        body,
        is_read: false,
        link: link || '',
      });

      // If email enabled, also send transactional email
      if (isEmailEnabled) {
        try {
          const { data: profile } = await supabase
            .from('profiles')
            .select('email, display_name')
            .eq('user_id', recipientId)
            .maybeSingle();

          if (profile?.email) {
            // Use event-specific template if available, fall back to notification-test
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
                  ...placeholders,
                },
              },
            });
          }
        } catch {
          // Email send failure shouldn't block notification
          console.warn('Email notification failed for', recipientId);
        }
      }
    }
  } catch (error) {
    console.error('Error sending notification:', error);
  }
}
