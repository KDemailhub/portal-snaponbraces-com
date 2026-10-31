import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/integrations/supabase/client'
import { useAuth } from '@/hooks/useAuth'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { displayStatus, type InboundStatus } from '@/lib/inbound-contact'
import { format } from 'date-fns'

interface Row { id: string; sender_email: string; sender_name: string; phone: string | null; subject: string; body: string; status: InboundStatus; verify_expires_at: string | null; verified_at: string | null; created_at: string }

export function ExternalInbox({ onReply }: { onReply: (email: string, subject: string) => void }) {
  const { user } = useAuth()
  const [view, setView] = useState<'inbox' | 'junk' | 'pending'>('inbox')
  const [rows, setRows] = useState<Row[]>([])
  const [trust, setTrust] = useState<Record<string, 'allowed' | 'blocked'>>({})
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const [{ data, error }, { data: senders }] = await Promise.all([
      supabase.from('inbound_messages').select('id, sender_email, sender_name, phone, subject, body, status, verify_expires_at, verified_at, created_at').order('created_at', { ascending: false }).limit(500),
      supabase.from('inbound_senders').select('email, trust').limit(2000),
    ])
    if (error) toast.error("Couldn't load website messages")
    setRows((data ?? []) as Row[])
    setTrust(Object.fromEntries((senders ?? []).map(s => [s.email, s.trust as 'allowed' | 'blocked'])))
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const move = async (r: Row, to: 'inbox' | 'junk', sender: 'allowed' | 'blocked' | null) => {
    const { error } = await supabase.from('inbound_messages').update({ status: to, reviewed_by: user?.id, reviewed_at: new Date().toISOString(), verify_token_hash: null }).eq('id', r.id)
    if (error) { toast.error('Could not move the message'); return }
    if (sender) {
      const { error: se } = await supabase.from('inbound_senders').upsert({ email: r.sender_email.toLowerCase(), trust: sender, updated_by: user?.id, updated_at: new Date().toISOString() })
      if (se) toast.error('Message moved, but sender rule was not saved')
    }
    toast.success(to === 'inbox' ? 'Moved to inbox' : 'Kept in junk')
    void load()
  }

  const shown = rows.filter(r => displayStatus(r.status, r.verify_expires_at) === (view === 'pending' ? 'pending_verification' : view))

  return (
    <div className="min-w-0 space-y-3">
      <div className="min-w-0 space-y-3">
        <Tabs className="min-w-0" value={view} onValueChange={v => setView(v as typeof view)}>
          <TabsList className="h-auto w-full sm:w-auto">
            <TabsTrigger value="inbox" className="text-xs">Inbox</TabsTrigger>
            <TabsTrigger value="junk" className="text-xs">Junk</TabsTrigger>
            <TabsTrigger value="pending" className="min-w-0 whitespace-normal text-xs">Awaiting confirmation</TabsTrigger>
          </TabsList>
        </Tabs>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">Messages sent through the public contact page ({typeof window !== 'undefined' ? window.location.origin : ''}/contact). Senders must confirm by email first.</p>
      </div>
      {loading ? <p className="text-sm text-muted-foreground py-8 text-center">Loading...</p>
        : shown.length === 0 ? <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Nothing here</CardContent></Card>
        : shown.map(r => {
          const t = trust[r.sender_email.toLowerCase()]
          return (
            <Card key={r.id} className="min-w-0"><CardContent className="min-w-0 p-3 sm:p-4 space-y-3">
              <Button variant="ghost" type="button" aria-expanded={open === r.id} className="h-auto w-full min-w-0 flex-col items-stretch whitespace-normal p-0 text-left hover:bg-transparent" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <div className="grid min-w-0 grid-cols-1 gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-2">
                  <div className="min-w-0 font-medium [overflow-wrap:anywhere]">{r.subject}</div>
                  <span className="text-xs text-muted-foreground shrink-0">{format(new Date(r.created_at), 'dd/MM/yyyy HH:mm')}</span>
                </div>
                <div className="min-w-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.sender_name} · {r.sender_email}{r.phone ? ` · ${r.phone}` : ''}
                  {r.verified_at ? <Badge variant="secondary" className="ml-2">Email confirmed</Badge> : <Badge variant="outline" className="ml-2">Not confirmed</Badge>}
                  {t && <Badge variant={t === 'blocked' ? 'destructive' : 'secondary'} className="ml-1">{t === 'blocked' ? 'Sender blocked' : 'Sender trusted'}</Badge>}
                </div>
              </Button>
              {open === r.id && <div role="region" aria-label="Message body" tabIndex={0} className="max-h-96 min-w-0 overflow-y-auto overscroll-contain border-l-2 border-primary/40 pl-3"><p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{r.body}</p></div>}
              <div className="flex flex-wrap gap-2 [&>button]:min-h-11 [&>button]:max-w-full [&>button]:h-auto [&>button]:whitespace-normal [&>button]:py-2">
                {view !== 'inbox' && <>
                  <Button size="sm" variant="outline" onClick={() => void move(r, 'inbox', null)}>Move to inbox</Button>
                  <Button size="sm" variant="outline" onClick={() => void move(r, 'inbox', 'allowed')}>Move to inbox and trust sender</Button>
                </>}
                {view !== 'junk' && <Button size="sm" variant="outline" onClick={() => void move(r, 'junk', null)}>Move to junk</Button>}
                {t !== 'blocked' && <Button size="sm" variant="ghost" onClick={() => void move(r, 'junk', 'blocked')}>Reject and block sender</Button>}
                {view === 'inbox' && <Button size="sm" onClick={() => onReply(r.sender_email, r.subject)}>Reply</Button>}
              </div>
            </CardContent></Card>
          )
        })}
    </div>
  )
}
