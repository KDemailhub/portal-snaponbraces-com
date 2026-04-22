/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'

interface Props { patient_name?: string; reason?: string; plan_name?: string }

const PlanRejectedEmail = ({ patient_name, reason, plan_name }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Plan rejected for {patient_name || 'patient'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>plan rejected</Text>
        <Heading style={h1}>Treatment plan needs revision</Heading>
        <Text style={text}>
          The plan{plan_name ? ` "${plan_name}"` : ''} for {patient_name || 'the patient'} was rejected.
        </Text>
        {reason ? <Text style={reasonStyle}>Reason: {reason}</Text> : null}
        <Hr style={hr} />
        <Text style={footer}>{SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: PlanRejectedEmail,
  subject: (d: Record<string, any>) => `Plan rejected: ${d?.patient_name || 'patient'}`,
  displayName: 'Plan rejected',
  previewData: { patient_name: 'Rahul Sharma', reason: 'Awaiting updated CBCT scan' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#dc2626', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700', color: '#111827', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 12px' }
const reasonStyle = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 24px', padding: '12px', backgroundColor: '#fef2f2', borderRadius: '6px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
