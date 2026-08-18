/**
 * ZeroAccessPanel — the plain explanation a signed-in person sees when their
 * access resolves to zero projects.
 *
 * Purely presentational: it grants nothing, hides nothing and changes no rule.
 * It replaces an empty dashboard, which reads as a broken app, with one
 * sentence that names the actual cause and who can fix it.
 */
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Link } from '@tanstack/react-router';
import { Link2Off, Mail, LifeBuoy, RefreshCw } from 'lucide-react';

interface Props {
  /** The signed-in person, in their own words — display name, else email. */
  personName: string;
  /** Their global role, for the admin they will quote it to. */
  role?: string | null;
  /** Administrator contact, when the deployment has published one. */
  adminEmail?: string | null;
  adminPhone?: string | null;
  onRecheck?: () => void;
}

export default function ZeroAccessPanel({ personName, role, adminEmail, adminPhone, onRecheck }: Props) {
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
          <Button asChild size="sm" variant="outline" className="gap-1">
            <Link to="/messages">
              <LifeBuoy className="h-3.5 w-3.5" /> Ask in messages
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