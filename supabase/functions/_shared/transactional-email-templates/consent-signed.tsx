/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'

interface Props { patient_name?: string; procedure?: string; signed_at?: string }

const ConsentSignedEmail = ({ patient_name, procedure, signed_at }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Consent signed by {patient_name || 'patient'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>consent signed</Text>
        <Heading style={h1}>Consent received</Heading>
        <Text style={text}>
          {patient_name || 'The patient'} has signed the consent form
          {procedure ? ` for ${procedure}` : ''}{signed_at ? ` on ${signed_at}` : ''}.
        </Text>
        <Hr style={hr} />
        <Text style={footer}>{SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: ConsentSignedEmail,
  subject: (d: Record<string, any>) => `Consent signed: ${d?.patient_name || 'patient'}`,
  displayName: 'Consent signed',
  previewData: { patient_name: 'Rahul Sharma', procedure: 'Aligner Therapy', signed_at: '15/01/2026' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#0891b2', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700', color: '#111827', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 24px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
