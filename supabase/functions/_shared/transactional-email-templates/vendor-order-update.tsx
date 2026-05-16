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
  event_type?: string
  vendor_name?: string
  order_ref?: string
  link?: string
}

const VendorOrderUpdateEmail = ({ title, body, event_type, vendor_name, order_ref, link }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{title || 'Vendor order update'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>{event_type ? event_type.replace(/[._]/g, ' ') : 'vendor order'}</Text>
        <Heading style={h1}>{title || 'Vendor order update'}</Heading>
        {vendor_name || order_ref ? (
          <Text style={subtle}>
            {vendor_name ? <>Vendor: <strong>{vendor_name}</strong></> : null}
            {vendor_name && order_ref ? ' · ' : ''}
            {order_ref ? <>Order: <strong>{order_ref}</strong></> : null}
          </Text>
        ) : null}
        <Text style={text}>{body || 'A vendor order has changed status.'}</Text>
        {link ? <Text style={text}><Link href={link} style={linkStyle}>Open in portal →</Link></Text> : null}
        <Hr style={hr} />
        <Text style={footer}>{SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: VendorOrderUpdateEmail,
  subject: (d: Record<string, any>) => d?.title || 'Vendor order update',
  displayName: 'Vendor order update',
  previewData: { title: 'Vendor acknowledged order', body: 'Vendor ABC has acknowledged your order #PO-1234.', event_type: 'vendor_order.acknowledged', vendor_name: 'ABC Dental', order_ref: 'PO-1234' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#f59e0b', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700', color: '#111827', margin: '0 0 8px' }
const subtle = { fontSize: '13px', color: '#6b7280', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 16px' }
const linkStyle = { color: '#f59e0b', textDecoration: 'underline' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
