import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { sender_name?: string; subject?: string; message_preview?: string }

const NewMessageEmail = ({ sender_name, subject, message_preview }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>New message from {sender_name || 'someone'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>New Message</Heading>
        <Text style={text}>You have a new message from <strong>{sender_name || 'a team member'}</strong>.</Text>
        {subject && <Text style={text}><strong>Subject:</strong> {subject}</Text>}
        {message_preview && <Text style={{ ...text, backgroundColor: '#f9fafb', padding: '12px', borderRadius: '6px' }}>{message_preview}</Text>}
        <Text style={text}>Log in to the portal to reply.</Text>
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: NewMessageEmail,
  subject: (d: Record<string,any>) => `New Message${d.subject ? ` — ${d.subject}` : ''}`,
  displayName: 'New direct message',
  previewData: { sender_name: 'Dr. Priya Iyer', subject: 'Aligner delivery update', message_preview: 'The aligners for patient Rahul are ready for dispatch.' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px', fontFamily: "'Space Grotesk', Arial, sans-serif" }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }
