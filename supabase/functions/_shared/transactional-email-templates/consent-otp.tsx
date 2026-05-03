/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Text, Hr,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snap-on Braces Portal'

interface ConsentOtpProps { code?: string; signerName?: string }

const ConsentOtpEmail = ({ code, signerName }: ConsentOtpProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your consent verification code is {code}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Verification code</Heading>
        <Text style={text}>Hi {signerName || 'there'},</Text>
        <Text style={text}>Use this 6-digit code to confirm your e-signature on the consent form. The code expires in 10 minutes.</Text>
        <Text style={codeBox}>{code || '000000'}</Text>
        <Hr style={hr} />
        <Text style={footer}>If you did not request this, please ignore this email. — {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: ConsentOtpEmail,
  subject: 'Your consent verification code',
  displayName: 'Consent OTP',
  previewData: { code: '482915', signerName: 'Patient' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const h1 = { fontSize: '20px', fontWeight: '700', color: '#111827', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 16px' }
const codeBox = { fontSize: '32px', letterSpacing: '8px', fontWeight: '700', color: '#111827', textAlign: 'center' as const, padding: '20px', backgroundColor: '#f3f4f6', borderRadius: '8px', margin: '16px 0' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
