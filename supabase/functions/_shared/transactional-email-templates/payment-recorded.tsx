import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { patient_name?: string; payment_amount?: string; payment_method?: string; invoice_number?: string }

const PaymentRecordedEmail = ({ patient_name, payment_amount, payment_method, invoice_number }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Payment recorded — {payment_amount || 'Amount'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Payment Recorded</Heading>
        <Text style={text}>A payment has been recorded for <strong>{patient_name || 'a patient'}</strong>.</Text>
        {payment_amount && <Text style={text}><strong>Amount:</strong> {payment_amount}</Text>}
        {payment_method && <Text style={text}><strong>Method:</strong> {payment_method}</Text>}
        {invoice_number && <Text style={text}><strong>Invoice:</strong> {invoice_number}</Text>}
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: PaymentRecordedEmail,
  subject: (d: Record<string,any>) => `Payment Recorded — ${d.payment_amount || d.patient_name || ''}`,
  displayName: 'Payment recorded',
  previewData: { patient_name: 'Rahul Sharma', payment_amount: '₹30,000', payment_method: 'UPI', invoice_number: 'INV-2025-0018' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px', fontFamily: "'Space Grotesk', Arial, sans-serif" }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }
