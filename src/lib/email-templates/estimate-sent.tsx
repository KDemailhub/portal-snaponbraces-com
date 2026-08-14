import * as React from 'react'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr, Section, Row, Column } from '@react-email/components'
import type { TemplateEntry } from './registry'

const SITE_NAME = 'Snapon Braces Portal'

interface Props {
  patient_name?: string
  invoice_number?: string
  total_amount?: string | number
  currency?: string
  valid_until?: string
  link?: string
}

const EstimateSentEmail = ({
  patient_name,
  invoice_number,
  total_amount,
  currency,
  valid_until,
  link,
}: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>
      Your treatment estimate {invoice_number ? `${invoice_number} ` : ''}is ready
    </Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Treatment Estimate</Heading>
        <Text style={text}>
          An estimate has been prepared{patient_name ? ` for ${patient_name}` : ''} and shared with you
          for review.
        </Text>

        <Section style={card}>
          {invoice_number && (
            <Row>
              <Column style={label}>Estimate</Column>
              <Column style={value}>{invoice_number}</Column>
            </Row>
          )}
          {total_amount !== undefined && total_amount !== null && total_amount !== '' && (
            <Row>
              <Column style={label}>Total</Column>
              <Column style={value}>
                {currency ? `${currency} ` : ''}
                {total_amount}
              </Column>
            </Row>
          )}
          {valid_until && (
            <Row>
              <Column style={label}>Valid until</Column>
              <Column style={value}>{valid_until}</Column>
            </Row>
          )}
        </Section>

        <Text style={text}>
          This estimate is an indication of cost for the proposed treatment and is not a request for
          payment. Please reply to this email or contact the practice with any questions, or to
          confirm you would like to go ahead.
        </Text>
        {link && (
          <Text style={text}>
            <a href={link} style={linkStyle}>
              View the estimate
            </a>
          </Text>
        )}

        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: EstimateSentEmail,
  subject: (d: Record<string, any>) =>
    d.invoice_number ? `Treatment estimate ${d.invoice_number}` : 'Your treatment estimate',
  displayName: 'Estimate shared with client',
  previewData: {
    patient_name: 'Rahul Sharma',
    invoice_number: 'EST-2026-0007',
    total_amount: '48,500.00',
    currency: 'INR',
    valid_until: '30/09/2026',
  },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px', fontFamily: "'Space Grotesk', Arial, sans-serif" }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const card = { backgroundColor: '#f8fafc', borderRadius: '8px', padding: '16px 18px', margin: '0 0 16px' }
const label = { fontSize: '13px', color: '#6b7280', padding: '4px 0', width: '40%' }
const value = { fontSize: '13px', color: '#111827', fontWeight: '600' as const, padding: '4px 0' }
const linkStyle = { color: '#0f766e', textDecoration: 'underline' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }
