import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'

interface Props { patient_name?: string; case_number?: string }

const CaseConvertedEmail = ({ patient_name, case_number }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Case converted to project — {patient_name || 'Patient'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Case Converted</Heading>
        <Text style={text}>The case for <strong>{patient_name || 'a patient'}</strong>{case_number ? ` (${case_number})` : ''} has been converted to an active project.</Text>
        <Text style={text}>You can now create treatment plans and track progress in the portal.</Text>
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: CaseConvertedEmail,
  subject: (d: Record<string,any>) => `Case Converted — ${d.patient_name || 'Patient'}`,
  displayName: 'Case converted to project',
  previewData: { patient_name: 'Rahul Sharma', case_number: 'WO-2025-0042' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px', fontFamily: "'Space Grotesk', Arial, sans-serif" }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }
