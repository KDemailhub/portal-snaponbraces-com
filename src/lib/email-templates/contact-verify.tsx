import * as React from 'react'
import { Body, Button, Container, Head, Heading, Html, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { SITE_NAME } from './brand'

interface Props { sender_name?: string; subject?: string; message_preview?: string; verify_link?: string }

const ContactVerifyEmail = ({ sender_name, subject, message_preview, verify_link }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Confirm your message to {SITE_NAME}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Please confirm your message</Heading>
        <Text style={text}>{sender_name ? `Hi ${sender_name}, ` : 'Hi, '}we received your message. To protect our team from spam, it is on hold until you confirm it was you.</Text>
        {subject && <Text style={text}><strong>Subject:</strong> {subject}</Text>}
        {message_preview && <Section style={quote}><Text style={quoteText}>{message_preview}</Text></Section>}
        {verify_link && <Section style={{ margin: '20px 0' }}><Button href={verify_link} style={button}>Confirm and send my message</Button></Section>}
        <Text style={note}>This link works for 30 minutes. If you did not write to us, ignore this email and the message will stay unread.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: ContactVerifyEmail,
  subject: (d: Record<string, any>) => `Confirm your message${d.subject ? `: ${d.subject}` : ''}`,
  displayName: 'Contact form verification',
  previewData: { sender_name: 'Jane', subject: 'Aligner enquiry', message_preview: 'Hello, I would like to know…', verify_link: 'https://portal.snaponbraces.com/contact/verify/abc' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#444', lineHeight: '1.6', margin: '0 0 12px' }
const quote = { backgroundColor: '#f9fafb', borderLeft: '3px solid hsl(187, 65%, 38%)', borderRadius: '6px', padding: '12px 14px' }
const quoteText = { fontSize: '14px', color: '#333', lineHeight: '1.6', margin: 0 }
const note = { fontSize: '12px', color: '#999', margin: '4px 0 0' }
const button = { backgroundColor: 'hsl(187, 65%, 32%)', color: '#ffffff', fontSize: '14px', fontWeight: '600' as const, padding: '10px 18px', borderRadius: '6px', textDecoration: 'none' }
