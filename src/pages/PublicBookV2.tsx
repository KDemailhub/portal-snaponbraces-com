/**
 * PublicBookV2 — unauthenticated /b/:token page. Wraps BookingCalendarPanel
 * with Snap-on Braces branding and a footer. Used for direct shared links;
 * the patient companion dashboard renders the same panel inside a Sheet.
 */
import { useEffect } from 'react';
import { useParams } from '@/lib/router-compat';
import { Card, CardContent } from '@/components/ui/card';
import SnaponLogo from '@/components/SnaponLogo';
import BookingCalendarPanel from '@/components/booking/BookingCalendarPanel';

export default function PublicBookV2() {
  const { token } = useParams();
  useEffect(() => { document.title = 'Book appointment · Snap-on Braces'; }, []);

  if (!token) return null;

  return (
    <div className="min-h-screen bg-muted/30 flex flex-col">
      <header className="px-4 py-4 flex justify-center border-b bg-background/80 backdrop-blur">
        <SnaponLogo size={32} />
      </header>
      <main className="flex-1 p-4">
        <div className="max-w-2xl mx-auto">
          <Card>
            <CardContent className="pt-6">
              <BookingCalendarPanel token={token} />
            </CardContent>
          </Card>
        </div>
      </main>
      <footer className="text-center text-xs text-muted-foreground py-4">
        © Snap-on Braces · portal.snaponbraces.com
      </footer>
    </div>
  );
}
