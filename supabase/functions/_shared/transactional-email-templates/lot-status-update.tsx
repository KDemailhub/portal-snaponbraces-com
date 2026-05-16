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
  lot_label?: string
  link?: string
}

const LotStatusUpdateEmail = ({ title, body, event_type, patient_name, lot_label, link }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{title || 'Lot status update'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>{event_type ? event_type.replace(/[._]/g, ' ') : 'lot update'}</Text>
        <Heading style={h1}>{title || 'Lot status update'}</Heading>
        {patient_name || lot_label ? (
          <Text style={subtle}>
            {patient_name ? <>Project: <strong>{patient_name}</strong></> : null}
            {patient_name && lot_label ? ' · ' : ''}
            {lot_label ? <>Lot: <strong>{lot_label}</strong></> : null}
          </Text>
        ) : null}
        <Text style={text}>{body || 'A device lot has changed status.'}</Text>
        {link ? <Text style={text}><Link href={link} style={linkStyle}>Open in portal →</Link></Text> : null}
        <Hr style={hr} />
        <Text style={footer}>{SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: LotStatusUpdateEmail,
  subject: (d: Record<string, any>) => d?.title || 'Lot status update',
  displayName: 'Lot status update',
  previewData: { title: 'Lot shipped', body: 'Lot #A7 has been shipped to the clinic.', event_type: 'aligner_lot.shipped', patient_name: 'Rahul Sharma', lot_label: 'A7' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#0ea5e9', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700', color: '#111827', margin: '0 0 8px' }
const subtle = { fontSize: '13px', color: '#6b7280', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 16px' }
const linkStyle = { color: '#0ea5e9', textDecoration: 'underline' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
