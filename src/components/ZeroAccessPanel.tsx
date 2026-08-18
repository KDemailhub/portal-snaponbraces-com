/**
 * ZeroAccessPanel — the plain explanation a signed-in person sees when their
 * access resolves to zero projects.
 *
 * Purely presentational: it grants nothing, hides nothing and changes no rule.
 * It replaces an empty dashboard, which reads as a broken app, with one
 * sentence that names the actual cause and who can fix it.
 *
 * TWO STATES, because they are two different situations and only one of them is
 * a fault:
 *   NOT LINKED  — no assignment and no Circle at all. Something is missing;
 *                 an administrator has to link the account. Show the actions.
 *   LINKED, IDLE — the account IS linked (name it), but that record has no
 *                 cases yet. Nothing is wrong, nothing to ask for, so the
 *                 "ask an administrator" actions are not offered.
 * Telling someone their setup is broken when it is correct sends them to an
 * administrator who then finds nothing to fix.
 */
import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Link } from '@tanstack/react-router';
import { Link2Off, Link2, Mail, LifeBuoy, RefreshCw, Send } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface Props {
  /** The signed-in person, in their own words — display name, else email. */
  personName: string;
  /** Their global role, for the admin they will quote it to. */
  role?: string | null;
  /**
   * Names of the records this account is linked to (clinic / lab / doctor /
   * company / circle). Empty means nothing is linked — the fault state.
   */
  linkedNames?: string[];
  /** Administrator contact, when the deployment has published one. */
  adminEmail?: string | null;
  adminPhone?: string | null;
  onRecheck?: () => void;
  /** How many platform administrators the message action will reach. */
  reachableAdmins?: number;
}

export default function ZeroAccessPanel({ personName, role, linkedNames = [], adminEmail, adminPhone, onRecheck, reachableAdmins = 0 }: Props) {
  const linked = linkedNames.length > 0;
  const linkedLabel =
    linkedNames.length === 1
      ? linkedNames[0]
      : `${linkedNames.slice(0, -1).join(', ')} and ${linkedNames[linkedNames.length - 1]}`;
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState(
    `My account (${personName}${role ? `, role ${role}` : ''}) is not linked to a clinic or lab, so I see no projects. Could you link it?`
  );
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const send = async () => {
    setSending(true);
    const { data, error } = await supabase.rpc('message_platform_admins', {
      _subject: 'Access request',
      _body: note.trim(),
    } as never);
    setSending(false);
    if (error) { toast.error(error.message); return; }
    setSent(true);
    toast.success(`Sent to ${data as number} administrator${(data as number) === 1 ? '' : 's'}`);
  };

  if (linked) {
    return (
      <div className="container max-w-xl py-12">
        <Card className="p-6 space-y-5 text-center">
          <div className="mx-auto w-11 h-11 rounded-full bg-muted flex items-center justify-center">
            <Link2 className="w-5 h-5 text-muted-foreground" />
          </div>

          <div className="space-y-2">
            <h1 className="text-lg font-semibold">No cases yet</h1>
            <p className="text-sm text-muted-foreground">
              You’re linked to <span className="font-medium text-foreground">{linkedLabel}</span>, but there are
              no cases under it yet. Cases will appear here as they are created.
            </p>
          </div>

          <div className="rounded-md border bg-muted/40 p-3 text-left text-sm space-y-1">
            <div>
              <span className="text-muted-foreground">Your account: </span>
              <span className="font-medium">{personName}</span>
              {role ? <span className="text-muted-foreground"> · {role.replace(/_/g, ' ')}</span> : null}
            </div>
            <div className="text-muted-foreground">
              Nothing is wrong and nothing needs doing — your account and its link are set up correctly.
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild size="sm" variant="ghost" className="gap-1">
              <Link to="/messages">
                <Mail className="h-3.5 w-3.5" /> Open messages
              </Link>
            </Button>
            {onRecheck && (
              <Button size="sm" variant="ghost" className="gap-1" onClick={onRecheck}>
                <RefreshCw className="h-3.5 w-3.5" /> Check again
              </Button>
            )}
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="container max-w-xl py-12">
      <Card className="p-6 space-y-5 text-center">
        <div className="mx-auto w-11 h-11 rounded-full bg-muted flex items-center justify-center">
          <Link2Off className="w-5 h-5 text-muted-foreground" />
        </div>

        <div className="space-y-2">
          <h1 className="text-lg font-semibold">You’re not linked to a clinic or lab yet</h1>
          <p className="text-sm text-muted-foreground">
            Ask your administrator to link your account so your projects appear here.
          </p>
        </div>

        <div className="rounded-md border bg-muted/40 p-3 text-left text-sm space-y-1">
          <div>
            <span className="text-muted-foreground">Your account: </span>
            <span className="font-medium">{personName}</span>
            {role ? <span className="text-muted-foreground"> · {role.replace(/_/g, ' ')}</span> : null}
          </div>
          <div className="text-muted-foreground">
            Nothing is wrong with your sign-in — you are signed in correctly. Your account simply has no
            clinic, lab, doctor or company linked to it, so there are no projects to show.
          </div>
          {(adminEmail || adminPhone) && (
            <div>
              <span className="text-muted-foreground">Administrator: </span>
              {adminEmail && (
                <a href={`mailto:${adminEmail}`} className="font-medium underline">
                  {adminEmail}
                </a>
              )}
              {adminEmail && adminPhone ? <span className="text-muted-foreground"> · </span> : null}
              {adminPhone && <span className="font-medium">{adminPhone}</span>}
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-center gap-2">
          {adminEmail && (
            <Button asChild size="sm" className="gap-1">
              <a
                href={`mailto:${adminEmail}?subject=${encodeURIComponent('Access request')}&body=${encodeURIComponent(
                  `Hello,\n\nMy account (${personName}${role ? `, role ${role}` : ''}) is not linked to a clinic or lab, so I see no projects. Could you link it?\n\nThank you.`
                )}`}
              >
                <Mail className="h-3.5 w-3.5" /> Email the administrator
              </a>
            </Button>
          )}
          {reachableAdmins > 0 && !sent && (
            <Button size="sm" variant="outline" className="gap-1" onClick={() => setAsking(v => !v)}>
              <LifeBuoy className="h-3.5 w-3.5" />
              Message the administrator{reachableAdmins === 1 ? '' : `s (${reachableAdmins})`}
            </Button>
          )}
          <Button asChild size="sm" variant="ghost" className="gap-1">
            <Link to="/messages">
              <Mail className="h-3.5 w-3.5" /> Open messages
            </Link>
          </Button>
          {onRecheck && (
            <Button size="sm" variant="ghost" className="gap-1" onClick={onRecheck}>
              <RefreshCw className="h-3.5 w-3.5" /> Check again
            </Button>
          )}
        </div>

        {asking && !sent && (
          <div className="space-y-2 text-left">
            <Textarea rows={4} value={note} onChange={e => setNote(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              This goes to every administrator on the account, so it does not depend on any one person being available.
            </p>
            <Button size="sm" className="gap-1" disabled={sending || !note.trim()} onClick={() => void send()}>
              <Send className="h-3.5 w-3.5" /> {sending ? 'Sending…' : 'Send request'}
            </Button>
          </div>
        )}

        {sent && (
          <p className="text-sm text-muted-foreground">
            Your request has been sent to the administrators. You can follow it up in Messages.
          </p>
        )}
      </Card>
    </div>
  );
}