import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Button, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'

interface Props { patient_name?: string; request_type?: string; case_number?: string; submitted_by?: string }

const CaseSubmittedEmail = ({ patient_name, request_type, case_number, submitted_by }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>New case submitted — {patient_name || 'Patient'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>New Case Submitted</Heading>
        <Text style={text}>A new case has been submitted{submitted_by ? ` by ${submitted_by}` : ''}.</Text>
        <Text style={detail}><strong>Patient:</strong> {patient_name || 'N/A'}</Text>
        <Text style={detail}><strong>Request Type:</strong> {request_type || 'N/A'}</Text>
        {case_number && <Text style={detail}><strong>Case #:</strong> {case_number}</Text>}
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: CaseSubmittedEmail,
  subject: (d: Record<string,any>) => `New Case Submitted — ${d.patient_name || 'Patient'}`,
  displayName: 'Case submitted confirmation',
  previewData: { patient_name: 'Rahul Sharma', request_type: 'Standard Aligner', case_number: 'WO-2025-0042', submitted_by: 'Dr. Priya' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px', fontFamily: "'Space Grotesk', Arial, sans-serif" }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const detail = { fontSize: '14px', color: '#333', lineHeight: '1.6', margin: '0 0 6px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }
