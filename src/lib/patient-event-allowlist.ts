/**
 * Patient-safe domain event allowlist.
 *
 * The patient journey timeline must NEVER expose internal events
 * (capacity overload, low stock, raw production stage names, etc).
 * This module defines the curated set of events patients can see and
 * provides a friendly humaniser per event.
 */

export interface PatientEventCopy {
  title: string;
  body?: string;
  /** Deep-link target tab inside the patient portal */
  tab?: 'appointments' | 'consents' | 'invoices' | 'aligners' | 'plans' | 'progress';
}

type Payload = Record<string, unknown>;

const fmtTime = (t: unknown) => (typeof t === 'string' ? t.substring(0, 5) : '');
const fmtDate = (d: unknown) => (typeof d === 'string' ? d : '');

export const PATIENT_EVENT_TYPES = new Set<string>([
  'appointment.confirmed',
  'appointment.cancelled',
  'appointment.rescheduled',
  'appointment.checked_in',
  'appointment.completed',
  'appointment.no_show',
  'consent.signed',
  'invoice.paid',
  'invoice.overdue',
  'shipment.delivered',
  'aligner.change_overdue',
  'treatment_plan.approve',
  'treatment_plan.completed',
]);

export function humanisePatientEvent(
  eventType: string,
  payload: Payload | null | undefined,
): PatientEventCopy | null {
  if (!PATIENT_EVENT_TYPES.has(eventType)) return null;
  const p = (payload || {}) as Payload;

  switch (eventType) {
    case 'appointment.confirmed':
      return { title: 'Appointment confirmed', body: `${fmtDate(p.appointment_date)} at ${fmtTime(p.start_time)}`, tab: 'appointments' };
    case 'appointment.cancelled':
      return { title: 'Appointment cancelled', body: `${fmtDate(p.appointment_date)} at ${fmtTime(p.start_time)}`, tab: 'appointments' };
    case 'appointment.rescheduled':
      return {
        title: 'Appointment rescheduled',
        body: `Moved from ${fmtDate(p.old_date)} ${fmtTime(p.old_time)} to ${fmtDate(p.new_date)} ${fmtTime(p.new_time)}`,
        tab: 'appointments',
      };
    case 'appointment.checked_in':
      return { title: 'Checked in', body: 'You were checked in for your appointment.', tab: 'appointments' };
    case 'appointment.completed':
      return { title: 'Visit completed', body: 'Your visit has been completed.', tab: 'appointments' };
    case 'appointment.no_show':
      return { title: 'Missed appointment', body: 'Marked as missed. Please contact us to rebook.', tab: 'appointments' };
    case 'consent.signed':
      return { title: 'Consent signed', body: 'Your consent form has been recorded.', tab: 'consents' };
    case 'invoice.paid':
      return { title: 'Payment received', body: 'Thank you — your payment has been recorded.', tab: 'invoices' };
    case 'invoice.overdue':
      return { title: 'Invoice overdue', body: 'A payment is past due.', tab: 'invoices' };
    case 'shipment.delivered':
      return { title: 'Your case has been delivered', body: 'Your treatment item has arrived.', tab: 'appointments' };
    case 'aligner.change_overdue':
      return { title: 'Time to switch aligners', body: 'Please confirm your next aligner change.', tab: 'aligners' };
    case 'treatment_plan.approve':
      return { title: 'Treatment plan approved', body: 'Your treatment plan is approved and underway.', tab: 'plans' };
    case 'treatment_plan.completed':
      return { title: 'Treatment plan completed', body: 'All steps in your treatment plan are complete.', tab: 'plans' };
    default:
      return null;
  }
}
