import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { patient_name?: string; plan_name?: string; remark_by?: string; remark_text?: string }

const NewRemarkEmail = ({ patient_name, plan_name, remark_by, remark_text }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>New remark on {plan_name || 'plan'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>New Remark</Heading>
        <Text style={text}>{remark_by || 'Someone'} added a remark on the plan for <strong>{patient_name || 'a patient'}</strong>.</Text>
        {plan_name && <Text style={text}><strong>Plan:</strong> {plan_name}</Text>}
        {remark_text && <Text style={{ ...text, backgroundColor: '#f9fafb', padding: '12px', borderRadius: '6px', borderLeft: '3px solid hsl(187, 65%, 38%)' }}>{remark_text}</Text>}
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: NewRemarkEmail,
  subject: (d: Record<string,any>) => `New Remark — ${d.patient_name || 'Plan'}`,
  displayName: 'New remark on plan',
  previewData: { patient_name: 'Rahul Sharma', plan_name: 'Orthodontic Plan', remark_by: 'Dr. Priya', remark_text: 'Please check IPR values for teeth 14-15.' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px', fontFamily: "'Space Grotesk', Arial, sans-serif" }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }
