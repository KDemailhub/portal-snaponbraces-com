import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { patient_name?: string; plan_name?: string }

const PlanPublishedEmail = ({ patient_name, plan_name }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Treatment plan published — {patient_name || 'Patient'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Plan Published</Heading>
        <Text style={text}>A treatment plan has been published for <strong>{patient_name || 'a patient'}</strong>.</Text>
        {plan_name && <Text style={text}><strong>Plan:</strong> {plan_name}</Text>}
        <Text style={text}>Log in to the portal to review the plan details.</Text>
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: PlanPublishedEmail,
  subject: (d: Record<string,any>) => `Plan Published — ${d.patient_name || 'Patient'}`,
  displayName: 'Treatment plan published',
  previewData: { patient_name: 'Rahul Sharma', plan_name: 'Orthodontic Plan' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px', fontFamily: "'Space Grotesk', Arial, sans-serif" }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }
