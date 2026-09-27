import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr, Section } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { applicant_name?: string; admin_name?: string; admin_email?: string; message?: string }

const Email = ({ applicant_name, admin_name, admin_email, message }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>We need a bit more information about your access request</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>A quick follow-up on your access request</Heading>
        <Text style={text}>Hi {applicant_name || 'there'},</Text>
        <Text style={text}>Thanks for requesting access to {SITE_NAME}. Before we approve your account, {admin_name || 'our team'} needs a little more information:</Text>
        <Section style={quote}><Text style={quoteText}>{message}</Text></Section>
        <Text style={text}>Simply reply to this email{admin_email ? ` (it goes directly to ${admin_email})` : ''} with your response and we'll continue with your request.</Text>
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: 'A quick follow-up on your access request',
  displayName: 'Signup info requested',
  previewData: { applicant_name: 'Priya', admin_name: 'Ravi', admin_email: 'ravi@portal.snaponbraces.com', message: 'Could you share your clinic registration number?' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const quote = { borderLeft: '3px solid #3b82f6', background: '#f0f6ff', padding: '12px 16px', margin: '12px 0', borderRadius: '4px' }
const quoteText = { fontSize: '14px', color: '#1f2937', whiteSpace: 'pre-wrap' as const, margin: '0' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }