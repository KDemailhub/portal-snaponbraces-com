/// <reference types="npm:@types/react@18.3.1" />

import * as React from 'npm:react@18.3.1'

import {
  Body,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Text,
} from 'npm:@react-email/components@0.0.22'

interface ReauthenticationEmailProps {
  token: string
}

export const ReauthenticationEmail = ({ token }: ReauthenticationEmailProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your verification code</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Confirm reauthentication</Heading>
        <Text style={text}>Use the code below to confirm your identity:</Text>
        <Text style={codeStyle}>{token}</Text>
        <Text style={footer}>
          This code will expire shortly. If you didn't request this, you can
          safely ignore this email.
        </Text>
      </Container>
    </Body>
  </Html>
)

export default ReauthenticationEmail

const main = {
  backgroundColor: '#ffffff',
  fontFamily: "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
}
const container = { padding: '32px 28px', maxWidth: '560px' }
const h1 = {
  fontFamily: "'Space Grotesk', 'DM Sans', sans-serif",
  fontSize: '24px',
  fontWeight: 'bold' as const,
  color: 'hsl(200, 25%, 10%)',
  margin: '0 0 20px',
}
const text = {
  fontSize: '15px',
  color: 'hsl(200, 10%, 45%)',
  lineHeight: '1.6',
  margin: '0 0 24px',
}
const codeStyle = {
  fontFamily: "'Space Grotesk', 'Courier New', monospace",
  fontSize: '32px',
  fontWeight: 'bold' as const,
  color: 'hsl(187, 65%, 38%)',
  letterSpacing: '6px',
  textAlign: 'center' as const,
  backgroundColor: 'hsl(200, 20%, 96%)',
  borderRadius: '10px',
  padding: '20px',
  margin: '0 0 30px',
}
const footer = {
  fontSize: '12px',
  color: 'hsl(200, 10%, 55%)',
  margin: '32px 0 0',
  borderTop: '1px solid hsl(200, 15%, 90%)',
  paddingTop: '20px',
}
