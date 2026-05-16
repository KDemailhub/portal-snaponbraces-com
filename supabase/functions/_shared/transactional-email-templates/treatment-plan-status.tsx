/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Text, Hr, Link,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'

interface Props {
  title?: string
  body?: string
  event_type?: string
  patient_name?: string
  link?: string
}

const TreatmentPlanStatusEmail = ({ title, body, event_type, patient_name, link }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{title || 'Treatment plan update'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>{event_type ? event_type.replace(/[._]/g, ' ') : 'treatment plan'}</Text>
        <Heading style={h1}>{title || 'Treatment plan update'}</Heading>
        {patient_name ? <Text style={subtle}>Project: <strong>{patient_name}</strong></Text> : null}
        <Text style={text}>{body || 'The treatment plan status has changed.'}</Text>
        {link ? <Text style={text}><Link href={link} style={linkStyle}>Open in portal →</Link></Text> : null}
        <Hr style={hr} />
        <Text style={footer}>{SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: TreatmentPlanStatusEmail,
  subject: (d: Record<string, any>) => d?.title || 'Treatment plan update',
  displayName: 'Treatment plan status',
  previewData: { title: 'Treatment plan approved', body: 'The treatment plan for Rahul Sharma has been approved.', event_type: 'treatment_plan.approved', patient_name: 'Rahul Sharma' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#10b981', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700', color: '#111827', margin: '0 0 8px' }
const subtle = { fontSize: '13px', color: '#6b7280', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 16px' }
const linkStyle = { color: '#10b981', textDecoration: 'underline' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
