import * as React from 'react'

export interface TemplateEntry {
  component: React.ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  to?: string
  displayName?: string
  previewData?: Record<string, any>
}

import { template as caseSubmitted } from './case-submitted'
import { template as caseConverted } from './case-converted'
import { template as planPublished } from './plan-published'
import { template as invoiceCreated } from './invoice-created'
import { template as estimateSent } from './estimate-sent'
import { template as paymentRecorded } from './payment-recorded'
import { template as newRemark } from './new-remark'
import { template as newMessage } from './new-message'
import { template as welcomeUser } from './welcome-user'
import { template as notificationTest } from './notification-test'
import { template as alignerConfirmed } from './aligner-change-confirmed'
import { template as alignerBacktracked } from './aligner-change-backtracked'
import { template as alignerFasttracked } from './aligner-change-fasttracked'
import { template as appointmentConfirmed } from './appointment-confirmed'
import { template as appointmentRejected } from './appointment-rejected'
import { template as appointmentRequested } from './appointment-requested'
import { template as appointmentRescheduled } from './appointment-rescheduled'
import { template as appointmentCancelled } from './appointment-cancelled'
import { template as bookingRequestReceived } from './booking-request-received'
import { template as bookingRequestDecided } from './booking-request-decided'
import { template as progressPhotoUploaded } from './progress-photo-uploaded'
import { template as planApproved } from './plan-approved'
import { template as planRejected } from './plan-rejected'
import { template as consentSigned } from './consent-signed'
import { template as consentOtp } from './consent-otp'
import { template as dispatchShipped } from './dispatch-shipped'
import { template as lowStockAlert } from './low-stock-alert'
import { template as eventUpdate } from './event-update'
import { template as lotStatusUpdate } from './lot-status-update'
import { template as vendorOrderUpdate } from './vendor-order-update'
import { template as treatmentPlanStatus } from './treatment-plan-status'
import { template as roleGranted } from './role-granted'
import { template as signupRequestReceived } from './signup-request-received'
import { template as signupInfoRequested } from './signup-info-requested'
import { template as signupApproved } from './signup-approved'
import { template as signupRejected } from './signup-rejected'
import { template as requestUpdate } from './request-update'
import { template as contactVerify } from './contact-verify'

export const TEMPLATES: Record<string, TemplateEntry> = {
  'case-submitted': caseSubmitted,
  'case-converted': caseConverted,
  'plan-published': planPublished,
  'invoice-created': invoiceCreated,
  'estimate-sent': estimateSent,
  'payment-recorded': paymentRecorded,
  'new-remark': newRemark,
  'new-message': newMessage,
  'welcome-user': welcomeUser,
  'notification-test': notificationTest,
  'aligner-change-confirmed': alignerConfirmed,
  'aligner-change-backtracked': alignerBacktracked,
  'aligner-change-fasttracked': alignerFasttracked,
  'appointment-confirmed': appointmentConfirmed,
  'appointment-rejected': appointmentRejected,
  'appointment-requested': appointmentRequested,
  'appointment-rescheduled': appointmentRescheduled,
  'appointment-cancelled': appointmentCancelled,
  'booking-request-received': bookingRequestReceived,
  'booking-request-decided': bookingRequestDecided,
  'progress-photo-uploaded': progressPhotoUploaded,
  'plan-approved': planApproved,
  'plan-rejected': planRejected,
  'consent-signed': consentSigned,
  'consent-otp': consentOtp,
  'dispatch-shipped': dispatchShipped,
  'low-stock-alert': lowStockAlert,
  'event-update': eventUpdate,
  'lot-status-update': lotStatusUpdate,
  'vendor-order-update': vendorOrderUpdate,
  'treatment-plan-status': treatmentPlanStatus,
  'role-granted': roleGranted,
  'signup-request-received': signupRequestReceived,
  'signup-info-requested': signupInfoRequested,
  'signup-approved': signupApproved,
  'signup-rejected': signupRejected,
  'request-update': requestUpdate,
  'contact-verify': contactVerify,
}
