/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'

interface Props { patient_name?: string; tracking_number?: string; carrier?: string; eta?: string }

const DispatchShippedEmail = ({ patient_name, tracking_number, carrier, eta }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Order shipped for {patient_name || 'patient'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>shipped</Text>
        <Heading style={h1}>Your order is on the way</Heading>
        <Text style={text}>
          The production job for {patient_name || 'the patient'} has been dispatched
          {carrier ? ` via ${carrier}` : ''}.
        </Text>
        {tracking_number ? <Text style={tracking}>Tracking: <strong>{tracking_number}</strong></Text> : null}
        {eta ? <Text style={text}>Estimated arrival: {eta}</Text> : null}
        <Hr style={hr} />
        <Text style={footer}>{SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: DispatchShippedEmail,
  subject: (d: Record<string, any>) => `Shipped: ${d?.patient_name || 'order'}`,
  displayName: 'Dispatch shipped',
  previewData: { patient_name: 'Rahul Sharma', tracking_number: 'BD123456789IN', carrier: 'BlueDart', eta: '17/01/2026' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#7c3aed', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700', color: '#111827', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 12px' }
const tracking = { fontSize: '14px', color: '#111827', lineHeight: '1.6', margin: '0 0 12px', padding: '12px', backgroundColor: '#f3f4f6', borderRadius: '6px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
