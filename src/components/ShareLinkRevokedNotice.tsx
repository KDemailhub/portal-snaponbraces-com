import { ShieldOff } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

export default function ShareLinkRevokedNotice({ message }: { message?: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-muted/20">
      <Card className="max-w-md w-full">
        <CardContent className="pt-8 pb-6 text-center space-y-3">
          <div className="mx-auto h-12 w-12 rounded-full bg-destructive/10 flex items-center justify-center">
            <ShieldOff className="h-6 w-6 text-destructive" />
          </div>
          <h1 className="text-lg font-semibold">Share link unavailable</h1>
          <p className="text-sm text-muted-foreground">
            {message || 'This share link has been revoked or has expired. Please contact the sender for a new link.'}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
