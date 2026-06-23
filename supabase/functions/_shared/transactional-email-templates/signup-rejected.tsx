import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr, Section } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { applicant_name?: string; reason?: string }

const Email = ({ applicant_name, reason }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Update on your {SITE_NAME} access request</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>About your access request</Heading>
        <Text style={text}>Hi {applicant_name || 'there'},</Text>
        <Text style={text}>Thanks for your interest in {SITE_NAME}. After review, we're unable to approve your access request at this time.</Text>
        {reason ? (
          <Section style={quote}><Text style={quoteText}>{reason}</Text></Section>
        ) : null}
        <Text style={text}>If you believe this was a mistake, simply reply to this email and our team will take another look.</Text>
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: 'Update on your access request',
  displayName: 'Signup rejected',
  previewData: { applicant_name: 'Priya', reason: '' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const quote = { borderLeft: '3px solid #d1d5db', background: '#f7f7f9', padding: '12px 16px', margin: '12px 0', borderRadius: '4px' }
const quoteText = { fontSize: '14px', color: '#1f2937', whiteSpace: 'pre-wrap' as const, margin: '0' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }