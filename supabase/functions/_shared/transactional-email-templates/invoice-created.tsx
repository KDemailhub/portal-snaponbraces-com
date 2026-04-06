import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { patient_name?: string; invoice_number?: string; amount?: string }

const InvoiceCreatedEmail = ({ patient_name, invoice_number, amount }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>New invoice created — {invoice_number || 'Invoice'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Invoice Created</Heading>
        <Text style={text}>A new invoice has been created for <strong>{patient_name || 'a patient'}</strong>.</Text>
        {invoice_number && <Text style={text}><strong>Invoice #:</strong> {invoice_number}</Text>}
        {amount && <Text style={text}><strong>Amount:</strong> {amount}</Text>}
        <Text style={text}>Log in to the portal to view invoice details.</Text>
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: InvoiceCreatedEmail,
  subject: (d: Record<string,any>) => `Invoice Created — ${d.invoice_number || d.patient_name || 'New'}`,
  displayName: 'Invoice created',
  previewData: { patient_name: 'Rahul Sharma', invoice_number: 'INV-2025-0018', amount: '₹45,000' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px', fontFamily: "'Space Grotesk', Arial, sans-serif" }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }
