/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { date?: string; time?: string; provider?: string; reason?: string; link?: string }

const Email = ({ date, time, provider, reason, link }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your appointment was cancelled</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>appointment</Text>
        <Heading style={h1}>Appointment cancelled</Heading>
        <Text style={text}>Your appointment on <strong>{date || ''}</strong> at <strong>{time || ''}</strong>{provider ? <> with <strong>{provider}</strong></> : null} has been cancelled.</Text>
        {reason && <Text style={text}><em>{reason}</em></Text>}
        {link && <Text style={text}><a href={link} style={anchor}>Book a new appointment →</a></Text>}
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: 'Your appointment was cancelled',
  displayName: 'Appointment — cancelled',
  previewData: { date: '22/04/2026', time: '10:30', provider: 'Dr. Demo' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#ef4444', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700' as const, color: '#111827', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 12px' }
const anchor = { color: '#0ea5e9', textDecoration: 'underline' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
