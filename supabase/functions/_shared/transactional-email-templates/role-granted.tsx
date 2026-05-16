/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Text, Hr, Link,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'

interface Props {
  title?: string
  body?: string
  recipient_name?: string
  role?: string
  link?: string
}

const RoleGrantedEmail = ({ title, body, recipient_name, role, link }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{title || 'A new role has been granted to you'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>access updated</Text>
        <Heading style={h1}>{title || 'New role granted'}</Heading>
        <Text style={text}>
          {recipient_name ? `Hi ${recipient_name},` : 'Hi,'} {body || `You have been granted the role ${role || ''} on ${SITE_NAME}.`}
        </Text>
        {link ? <Text style={text}><Link href={link} style={linkStyle}>Open the portal →</Link></Text> : null}
        <Hr style={hr} />
        <Text style={footer}>{SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: RoleGrantedEmail,
  subject: (d: Record<string, any>) => d?.title || 'A new role has been granted to you',
  displayName: 'Role granted',
  previewData: { title: 'You are now a Coordinator', recipient_name: 'Asha', role: 'coordinator', body: 'You have been granted the coordinator role.' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#8b5cf6', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700', color: '#111827', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 16px' }
const linkStyle = { color: '#8b5cf6', textDecoration: 'underline' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
