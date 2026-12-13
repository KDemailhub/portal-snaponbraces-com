import { useState } from 'react';
import { CheckCircle } from 'lucide-react';
import { toast } from 'sonner';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { issueDraftInvoice } from '@/services/billing';

export default function IssueInvoiceMenuItem({ invoiceId, onIssued }: { invoiceId: string; onIssued: () => void }) {
  const [busy, setBusy] = useState(false);
  return <DropdownMenuItem disabled={busy} onSelect={async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await issueDraftInvoice(invoiceId);
      if (!result.saved) { toast.error(result.error); return; }
      onIssued();
      toast.success('Invoice issued');
    } catch { toast.error('Could not issue the invoice. Please try again.'); }
    finally { setBusy(false); }
  }}><CheckCircle className="w-3 h-3 mr-2" />{busy ? 'Issuing…' : 'Issue Invoice'}</DropdownMenuItem>;
}