import * as React from 'react'
import { Body, Container, Head, Heading, Html, Preview, Text, Button, Hr } from '@react-email/components'
import type { TemplateEntry } from './registry'
import { SITE_NAME } from './brand'

interface Props {
  audience?: 'creator' | 'owner' | 'admin'
  kind?: 'case' | 'order' | 'item_request'
  decision?: 'approved' | 'rejected'
  reason?: string
  project_name?: string
  existing_project?: boolean
  request_name?: string
  reference?: string
  submitted_by?: string
  organisation?: string
  summary?: string
  link?: string
}

const whatOf = (p: Props) => p.kind === 'order' ? 'order' : p.kind === 'item_request' ? 'item request' : (p.existing_project ? 'work request' : 'case request')
const labelOf = (p: Props) => [p.project_name, p.request_name].filter(Boolean).join(' — ')
const headline = (p: Props) => {
  const what = whatOf(p)
  if (p.decision === 'approved') return `Your ${what} was approved`
  if (p.decision === 'rejected') return `Your ${what} was declined`
  if (p.audience === 'creator') return `We've received your ${what}`
  if (p.audience === 'owner') return `Your team submitted a ${what}`
  return `New ${what} received`
}

const RequestUpdateEmail = (p: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{headline(p)} — {labelOf(p)}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>{headline(p)}</Heading>
        <Text style={text}>
          {p.decision === 'approved'
            ? 'Good news. The item is now in the Shop and you can order it.'
            : p.decision === 'rejected'
            ? 'We are unable to add this item to the Shop at the moment.'
            : p.audience === 'creator'
            ? 'Thank you. Your submission is recorded and our team will review it. You can follow it in the app at any time.'
            : `${p.submitted_by || 'A user'}${p.organisation ? ` (${p.organisation})` : ''} has submitted this.`}
        </Text>
        {p.project_name && <Text style={detail}><strong>Project:</strong> {p.project_name}</Text>}
        <Text style={detail}><strong>{p.kind === 'order' ? 'Order' : p.kind === 'item_request' ? 'Item' : 'Request'}:</strong> {p.request_name || 'N/A'}</Text>
        {p.reference && <Text style={detail}><strong>Reference:</strong> {p.reference}</Text>}
        {p.reason && <Text style={detail}><strong>Note from our team:</strong> {p.reason}</Text>}
        {p.summary && <Text style={detail}><strong>Details:</strong> {p.summary}</Text>}
        {p.link && <Button style={button} href={p.link}>Open in app</Button>}
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: RequestUpdateEmail,
  subject: (d: Record<string, any>) => {
    const w = whatOf(d as Props)
    const what = w.charAt(0).toUpperCase() + w.slice(1)
    if (d.decision) return `${what} ${d.decision === 'approved' ? 'approved' : 'declined'} — ${labelOf(d as Props) || d.reference || ''}`.trim()
    const lead = d.audience === 'creator' ? `${what} received` : `New ${w}`
    return `${lead} — ${labelOf(d as Props) || d.reference || ''}`.trim()
  },
  displayName: 'Case request / order / item request notice',
  previewData: { audience: 'admin', kind: 'case', project_name: 'Rahul Sharma', existing_project: true, request_name: 'Refinement', reference: 'CR-0042', submitted_by: 'Joan', organisation: 'Pandental Surgery', summary: '2 services — USD 165.00' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'DM Sans', Arial, sans-serif" }
const container = { padding: '24px 32px', maxWidth: '560px', margin: '0 auto' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#1a1a1a', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#555', lineHeight: '1.6', margin: '0 0 12px' }
const detail = { fontSize: '14px', color: '#333', lineHeight: '1.6', margin: '0 0 6px' }
const button = { backgroundColor: '#1a1a1a', color: '#ffffff', padding: '10px 18px', borderRadius: '6px', fontSize: '14px', textDecoration: 'none', marginTop: '12px' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999', margin: '0' }
