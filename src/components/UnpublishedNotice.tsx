/**
 * UnpublishedNotice — branded fallback shown when a share token is revoked,
 * expired, never published, or otherwise unavailable. Mentions only Snap-on
 * Braces; never references the underlying platform.
 */
import { ShieldOff, Mail } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import SnaponLogo from '@/components/SnaponLogo';

interface Props {
  title?: string;
  message?: string;
  contactEmail?: string;
}

export default function UnpublishedNotice({
  title = 'This treatment report is not currently shared',
  message = 'The link you opened has been retired or has not been published yet. Please contact your clinician for the latest version.',
  contactEmail = 'info@portal.snaponbraces.com',
}: Props) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-muted/20">
      <div className="mb-6">
        <SnaponLogo size={40} />
      </div>
      <Card className="max-w-md w-full">
        <CardContent className="pt-8 pb-6 text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-full bg-destructive/10 flex items-center justify-center">
            <ShieldOff className="h-6 w-6 text-destructive" />
          </div>
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{message}</p>
          <a
            href={`mailto:${contactEmail}`}
            className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
          >
            <Mail className="h-3.5 w-3.5" />
            {contactEmail}
          </a>
        </CardContent>
      </Card>
      <p className="mt-6 text-xs text-muted-foreground">© Snap-on Braces · portal.snaponbraces.com</p>
    </div>
  );
}
