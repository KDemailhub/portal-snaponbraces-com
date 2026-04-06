/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Text, Hr,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'

interface NotificationTestProps {
  title?: string
  body?: string
  event_type?: string
}

const NotificationTestEmail = ({ title, body, event_type }: NotificationTestProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{title || 'Notification Test'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>{event_type || 'test'}</Text>
        <Heading style={h1}>{title || 'Notification Test'}</Heading>
        <Text style={text}>{body || 'This is a test notification email.'}</Text>
        <Hr style={hr} />
        <Text style={footer}>This is a test email from {SITE_NAME}.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: NotificationTestEmail,
  subject: (data: Record<string, any>) => data?.title || 'Notification Test',
  displayName: 'Notification test',
  previewData: { title: 'New Case: Rahul Sharma', body: 'A new case has been submitted for Rahul Sharma.', event_type: 'new_case' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#6366f1', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700', color: '#111827', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 24px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
