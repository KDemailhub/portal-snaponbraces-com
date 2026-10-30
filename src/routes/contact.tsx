import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'

export const Route = createFileRoute('/contact')({
  head: () => ({
    meta: [
      { title: 'Contact Snapon Braces' },
      { name: 'description', content: 'Send a message to the Snapon Braces team. We confirm your email before your message reaches us.' },
      { property: 'og:title', content: 'Contact Snapon Braces' },
      { property: 'og:description', content: 'Send a message to the Snapon Braces team.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
    ],
  }),
  component: ContactPage,
})

function ContactPage() {
  const [form, setForm] = useState({ name: '', email: '', phone: '', subject: '', message: '', website: '' })
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setState('sending')
    try {
      const res = await fetch('/api/public/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setError(j.error || 'Something went wrong.'); setState('idle'); return }
      setState('sent')
    } catch { setError('Could not reach the portal. Check your connection.'); setState('idle') }
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="w-full max-w-lg"><CardContent className="p-6 space-y-4">
        <h1 className="text-2xl font-semibold">Contact Snapon Braces</h1>
        {state === 'sent' ? (
          <div className="space-y-2">
            <p className="font-medium">Check your email</p>
            <p className="text-sm text-muted-foreground">We sent you a link to confirm your message. It reaches our team only after you click it, within 30 minutes.</p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <p className="text-sm text-muted-foreground">After sending, we will email you a link to confirm it was you.</p>
            <div><Label htmlFor="c-name">Your name</Label><Input id="c-name" required maxLength={120} value={form.name} onChange={set('name')} /></div>
            <div><Label htmlFor="c-email">Email</Label><Input id="c-email" type="email" required maxLength={254} value={form.email} onChange={set('email')} /></div>
            <div><Label htmlFor="c-phone">Phone (optional)</Label><Input id="c-phone" maxLength={40} value={form.phone} onChange={set('phone')} /></div>
            <div><Label htmlFor="c-subject">Subject</Label><Input id="c-subject" required maxLength={200} value={form.subject} onChange={set('subject')} /></div>
            <div><Label htmlFor="c-message">Message</Label><Textarea id="c-message" required rows={6} maxLength={5000} value={form.message} onChange={set('message')} /></div>
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={form.website} onChange={set('website')} />
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={state === 'sending'} className="w-full">{state === 'sending' ? 'Sending…' : 'Send message'}</Button>
          </form>
        )}
      </CardContent></Card>
    </div>
  )
}
