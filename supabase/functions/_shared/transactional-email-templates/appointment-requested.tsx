/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { date?: string; time?: string; provider?: string; link?: string; patient?: string }

const Email = ({ date, time, provider, link, patient }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>New appointment request</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>appointment</Text>
        <Heading style={h1}>New appointment request</Heading>
        <Text style={text}>{patient ? <><strong>{patient}</strong> has requested an appointment</> : 'A new appointment has been requested'} on <strong>{date || 'TBD'}</strong> at <strong>{time || ''}</strong>{provider ? <> with <strong>{provider}</strong></> : null}.</Text>
        {link && <Text style={text}><a href={link} style={anchor}>Review request →</a></Text>}
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: 'New appointment request',
  displayName: 'Appointment — requested',
  previewData: { date: '22/04/2026', time: '10:30', provider: 'Dr. Demo', patient: 'Jane Patient' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#0ea5e9', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700' as const, color: '#111827', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 12px' }
const anchor = { color: '#0ea5e9', textDecoration: 'underline' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
