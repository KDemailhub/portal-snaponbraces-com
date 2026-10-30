import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'

export const Route = createFileRoute('/contact/verify/$token')({
  head: () => ({
    meta: [
      { title: 'Confirm your message — Snapon Braces' },
      { name: 'description', content: 'Confirm the message you sent to Snapon Braces.' },
      { name: 'robots', content: 'noindex, nofollow' },
      { property: 'og:title', content: 'Confirm your message — Snapon Braces' },
      { property: 'og:description', content: 'Confirm the message you sent to Snapon Braces.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
    ],
  }),
  component: VerifyPage,
})

function VerifyPage() {
  const { token } = Route.useParams()
  const [result, setResult] = useState<'checking' | 'confirmed' | 'expired' | 'invalid'>('checking')
  useEffect(() => {
    fetch('/api/public/contact-verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
      .then(r => r.json()).then(j => setResult(j.result ?? 'invalid')).catch(() => setResult('invalid'))
  }, [token])
  const copy = {
    checking: ['Confirming…', 'One moment.'],
    confirmed: ['Thank you — your message is confirmed', 'Our team will read it and reply by email.'],
    expired: ['This link has expired', 'Please send your message again from the contact page.'],
    invalid: ['This link is not valid', 'It may already have been used. If you need to, send your message again.'],
  }[result]
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="w-full max-w-md"><CardContent className="p-6 space-y-2">
        <h1 className="text-xl font-semibold">{copy[0]}</h1>
        <p className="text-sm text-muted-foreground">{copy[1]}</p>
        {(result === 'expired' || result === 'invalid') && <a href="/contact" className="text-sm text-primary underline">Go to contact page</a>}
      </CardContent></Card>
    </div>
  )
}
