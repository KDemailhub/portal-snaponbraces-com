/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'

export interface TemplateEntry {
  component: React.ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  to?: string
  displayName?: string
  previewData?: Record<string, any>
}

import { template as caseSubmitted } from './case-submitted.tsx'
import { template as caseConverted } from './case-converted.tsx'
import { template as planPublished } from './plan-published.tsx'
import { template as invoiceCreated } from './invoice-created.tsx'
import { template as paymentRecorded } from './payment-recorded.tsx'
import { template as newRemark } from './new-remark.tsx'
import { template as newMessage } from './new-message.tsx'
import { template as welcomeUser } from './welcome-user.tsx'
import { template as notificationTest } from './notification-test.tsx'
import { template as alignerConfirmed } from './aligner-change-confirmed.tsx'
import { template as alignerBacktracked } from './aligner-change-backtracked.tsx'
import { template as alignerFasttracked } from './aligner-change-fasttracked.tsx'
import { template as appointmentConfirmed } from './appointment-confirmed.tsx'
import { template as appointmentRejected } from './appointment-rejected.tsx'
import { template as appointmentRequested } from './appointment-requested.tsx'
import { template as appointmentRescheduled } from './appointment-rescheduled.tsx'
import { template as appointmentCancelled } from './appointment-cancelled.tsx'
import { template as bookingRequestReceived } from './booking-request-received.tsx'
import { template as bookingRequestDecided } from './booking-request-decided.tsx'
import { template as progressPhotoUploaded } from './progress-photo-uploaded.tsx'
import { template as planApproved } from './plan-approved.tsx'
import { template as planRejected } from './plan-rejected.tsx'
import { template as consentSigned } from './consent-signed.tsx'
import { template as consentOtp } from './consent-otp.tsx'
import { template as dispatchShipped } from './dispatch-shipped.tsx'
import { template as lowStockAlert } from './low-stock-alert.tsx'
import { template as eventUpdate } from './event-update.tsx'
import { template as lotStatusUpdate } from './lot-status-update.tsx'
import { template as vendorOrderUpdate } from './vendor-order-update.tsx'
import { template as treatmentPlanStatus } from './treatment-plan-status.tsx'
import { template as roleGranted } from './role-granted.tsx'
import { template as signupRequestReceived } from './signup-request-received.tsx'
import { template as signupInfoRequested } from './signup-info-requested.tsx'
import { template as signupApproved } from './signup-approved.tsx'
import { template as signupRejected } from './signup-rejected.tsx'

export const TEMPLATES: Record<string, TemplateEntry> = {
  'case-submitted': caseSubmitted,
  'case-converted': caseConverted,
  'plan-published': planPublished,
  'invoice-created': invoiceCreated,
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
}
