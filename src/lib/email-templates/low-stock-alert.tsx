import * as React from 'react'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr } from '@react-email/components'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'

interface Props { item_name?: string; current_stock?: string; min_stock?: string; unit?: string }

const LowStockEmail = ({ item_name, current_stock, min_stock, unit }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Low stock alert: {item_name || 'item'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>low stock</Text>
        <Heading style={h1}>Inventory needs reordering</Heading>
        <Text style={text}>
          <strong>{item_name || 'An item'}</strong> has dropped to{' '}
          {current_stock || '0'} {unit || ''} (minimum: {min_stock || '0'}).
        </Text>
        <Hr style={hr} />
        <Text style={footer}>{SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: LowStockEmail,
  subject: (d: Record<string, any>) => `Low stock: ${d?.item_name || 'item'}`,
  displayName: 'Low stock alert',
  previewData: { item_name: 'Aligner Sheets 0.75mm', current_stock: '5', min_stock: '20', unit: 'sheets' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#ea580c', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700', color: '#111827', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 24px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
