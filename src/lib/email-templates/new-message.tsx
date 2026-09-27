import * as React from 'react'
import { Body, Button, Container, Head, Heading, Hr, Html, Link, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'

import { SITE_NAME } from './brand'

interface AttachmentLink { name?: string; url?: string; size_label?: string }
interface Props {
  sender_name?: string
  recipient_name?: string
  subject?: string
  /** The message body, already reduced to readable lines. */
  message_paragraphs?: string[]
  /** Older callers pass a single preview string. */
  message_preview?: string
  attachments?: AttachmentLink[]
  link?: string
  /** Private one-thread reply page — no sign-in needed. */
  reply_link?: string
}

const NewMessageEmail = ({
  sender_name, recipient_name, subject, message_paragraphs, message_preview, attachments, link, reply_link,
}: Props) => {

  const lines = (message_paragraphs && message_paragraphs.length > 0)
    ? message_paragraphs
    : (message_preview ? [message_preview] : [])
  const files = (attachments ?? []).filter(a => a?.url)

  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{`New message from ${sender_name || 'someone'}${subject ? ` — ${subject}` : ''}`}</Preview>
      <Body style={main}>
        <Container style={container}>
          <Heading style={h1}>New message</Heading>
          <Text style={text}>
            {recipient_name ? `Hi ${recipient_name}, ` : ''}
            you have a new message from <strong>{sender_name || 'a team member'}</strong>.
          </Text>
          {subject && <Text style={text}><strong>Subject:</strong> {subject}</Text>}

          {lines.length > 0 && (
            <Section style={quote}>
              {lines.map((line, i) => (
                <Text key={i} style={quoteText}>{line}</Text>
              ))}
            </Section>
          )}

          {files.length > 0 && (
            <Section style={{ margin: '16px 0 0' }}>
              <Text style={label}>{files.length === 1 ? 'Attachment' : `Attachments (${files.length})`}</Text>
              {files.map((f, i) => (
                <Text key={i} style={fileRow}>
                  <Link href={f.url} style={fileLink}>{f.name || 'Attachment'}</Link>
                  {f.size_label ? ` — ${f.size_label}` : ''}
                </Text>
              ))}
              <Text style={note}>Attachment links stay open for thirty days.</Text>
            </Section>
          )}

          {reply_link && (
            <Section style={{ margin: '20px 0 0' }}>
              <Button href={reply_link} style={button}>Reply to this message</Button>
              <Text style={note}>Opens a private page for this conversation only — no password needed. Valid for thirty days.</Text>
            </Section>
          )}

          {link && (
            <Section style={{ margin: reply_link ? '10px 0 0' : '20px 0 0' }}>
              {reply_link
                ? <Link href={link} style={fileLink}>Or open the conversation in the app</Link>
                : <Button href={link} style={button}>Open the conversation</Button>}
            </Section>
          )}


          <Hr style={hr} />
          <Text style={footer}>— {SITE_NAME}</Text>
        </Container>
      </Body>
    </Html>
  )
}

export const template = {
  component: NewMessageEmail,
  subject: (d: Record<string, any>) => `New message${d.subject ? ` — ${d.subject}` : ''}`,
  displayName: 'New direct message',
  previewData: {
    sender_name: 'Dr. Priya Iyer',
    recipient_name: 'Empire Dental Clinic',
    subject: 'Aligner delivery update',
    message_paragraphs: [
      'The aligners for Rahul are ready for dispatch.',
      'Please confirm the delivery address before Friday.',
    ],
    attachments: [{ name: 'dispatch-note.pdf', url: 'https://example.com/file.pdf', size_label: '0.42 MB' }],
    link: 'https://portal.snaponbraces.com/messages',
    reply_link: 'https://portal.snaponbraces.com/mr/example-code',

  },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px', fontFamily: "'Space Grotesk', Arial, sans-serif" }
const text = { fontSize: '14px', color: '#444', lineHeight: '1.6', margin: '0 0 12px' }
const quote = { backgroundColor: '#f9fafb', borderLeft: '3px solid hsl(187, 65%, 38%)', borderRadius: '6px', padding: '12px 14px', margin: '4px 0 0' }
const quoteText = { fontSize: '14px', color: '#333', lineHeight: '1.6', margin: '0 0 8px' }
const label = { fontSize: '12px', fontWeight: '700' as const, color: '#555', textTransform: 'uppercase' as const, letterSpacing: '0.04em', margin: '0 0 8px' }
const fileRow = { fontSize: '14px', color: '#444', margin: '0 0 6px' }
const fileLink = { color: 'hsl(187, 65%, 30%)', textDecoration: 'underline' }
const note = { fontSize: '12px', color: '#999', margin: '4px 0 0' }
const button = { backgroundColor: 'hsl(187, 65%, 32%)', color: '#ffffff', fontSize: '14px', fontWeight: '600' as const, padding: '10px 18px', borderRadius: '6px', textDecoration: 'none' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }
