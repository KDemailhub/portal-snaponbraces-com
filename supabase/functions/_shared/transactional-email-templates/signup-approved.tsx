import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr, Button, Section } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { applicant_name?: string; role?: string; action_link?: string; extra_note?: string }

const Email = ({ applicant_name, role, action_link, extra_note }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your {SITE_NAME} account is ready — set your password</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Welcome to {SITE_NAME}</Heading>
        <Text style={text}>Hi {applicant_name || 'there'},</Text>
        <Text style={text}>Your access request has been approved{role ? ` and you've been assigned the ${role} role` : ''}. Set your password using the secure link below — it'll sign you in for the first time:</Text>
        <Section style={{ textAlign: 'center', margin: '20px 0' }}>
          <Button href={action_link} style={btn}>Set my password</Button>
        </Section>
        <Text style={small}>If the button doesn't work, copy this link into your browser:</Text>
        <Text style={link}>{action_link}</Text>
        {extra_note ? (<>
          <Hr style={hr} />
          <Text style={text}>{extra_note}</Text>
        </>) : null}
        <Hr style={hr} />
        <Text style={footer}>This link is valid for a limited time. If it expires, request a new one from the sign-in page.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: 'Your Snapon Braces account is ready',
  displayName: 'Signup approved',
  previewData: { applicant_name: 'Priya', role: 'doctor', action_link: 'https://portal.snaponbraces.com/reset-password' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const small = { fontSize: '12px', color: '#777', margin: '12px 0 4px' }
const link = { fontSize: '12px', color: '#3b82f6', wordBreak: 'break-all' as const, margin: '0' }
const btn = { background: '#1a1a1a', color: '#ffffff', padding: '12px 24px', borderRadius: '6px', textDecoration: 'none', fontWeight: 600 as const, fontSize: '14px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }