/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Body, Container, Head, Heading, Html, Preview, Text, Hr, Section } from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Snapon Braces Portal'
interface Props { patient_name?: string; aligner_number?: string|number; arch?: string; date?: string; note_line?: string; link?: string }

const Email = ({ patient_name, aligner_number, arch, date, note_line, link }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Backtracked to aligner #{aligner_number}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={badge}>backtrack</Text>
        <Heading style={h1}>Aligner #{aligner_number} backtracked</Heading>
        <Section>
          <Text style={text}><strong>{patient_name || 'Patient'}</strong> backtracked to aligner <strong>#{aligner_number}</strong> ({arch || 'arch'}) on <strong>{date || 'today'}</strong>. Future stages have been re-baselined.</Text>
          {note_line && <Text style={note}>{note_line}</Text>}
        </Section>
        {link && <Text style={text}><a href={link} style={anchor}>Review schedule →</a></Text>}
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME}</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: (d: Record<string, any>) => `${d?.patient_name || 'Patient'}: aligner #${d?.aligner_number ?? ''} backtracked`,
  displayName: 'Aligner — backtracked',
  previewData: { patient_name: 'Rahul Sharma', aligner_number: 4, arch: 'Lower', date: '20/04/2026', note_line: 'Note: stage 5 not seating fully.' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px', margin: '0 auto' }
const badge = { fontSize: '11px', color: '#f59e0b', textTransform: 'uppercase' as const, letterSpacing: '0.5px', margin: '0 0 8px' }
const h1 = { fontSize: '20px', fontWeight: '700' as const, color: '#111827', margin: '0 0 16px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 12px' }
const note = { fontSize: '13px', color: '#4b5563', fontStyle: 'italic' as const, margin: '0 0 12px', padding: '8px 12px', background: '#fffbeb', borderLeft: '3px solid #f59e0b' }
const anchor = { color: '#f59e0b', textDecoration: 'underline' }
const hr = { borderColor: '#e5e7eb', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#9ca3af', margin: '0' }
