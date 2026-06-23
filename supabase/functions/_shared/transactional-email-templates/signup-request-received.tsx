import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr, Section } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props {
  admin_name?: string
  applicant_name?: string
  applicant_email?: string
  applicant_phone?: string
  applicant_city?: string
  applicant_title?: string
  applicant_organization?: string
}

const Email = ({ admin_name, applicant_name, applicant_email, applicant_phone, applicant_city, applicant_title, applicant_organization }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>New access request from {applicant_name}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>New signup request</Heading>
        <Text style={text}>Hi {admin_name || 'Admin'},</Text>
        <Text style={text}>A new external user has requested access to {SITE_NAME}:</Text>
        <Section style={card}>
          <Text style={row}><strong>Name:</strong> {applicant_title ? `${applicant_title} ` : ''}{applicant_name}</Text>
          <Text style={row}><strong>Email:</strong> {applicant_email}</Text>
          <Text style={row}><strong>Phone:</strong> {applicant_phone}</Text>
          <Text style={row}><strong>City:</strong> {applicant_city}</Text>
          {applicant_organization ? <Text style={row}><strong>Organization:</strong> {applicant_organization}</Text> : null}
        </Section>
        <Text style={text}>Review and act on it in the Admin → Signup Requests section.</Text>
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: 'New signup request',
  displayName: 'Signup request received (admin)',
  previewData: {
    admin_name: 'Admin',
    applicant_name: 'Dr. Priya Iyer',
    applicant_email: 'priya@clinic.com',
    applicant_phone: '+91 9876543210',
    applicant_city: 'Mumbai',
    applicant_title: 'Dr.',
    applicant_organization: 'Iyer Dental',
  },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const card = { background: '#f7f7f9', borderRadius: '8px', padding: '14px 18px', margin: '12px 0' }
const row = { fontSize: '13px', color: '#333', margin: '4px 0' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }