import { useState } from 'react';
import { CheckCircle } from 'lucide-react';
import { toast } from 'sonner';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { issueDraftInvoice } from '@/services/billing';
import { useAuth } from '@/hooks/useAuth';
import { logAction } from '@/lib/audit';

export default function IssueInvoiceMenuItem({ invoiceId, onIssued }: { invoiceId: string; onIssued: () => void }) {
  const [busy, setBusy] = useState(false);
  const { user } = useAuth();
  return <DropdownMenuItem disabled={busy} onSelect={async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await issueDraftInvoice(invoiceId);
      if (!result.saved) { toast.error(result.error); return; }
      if (user) await logAction({ action: 'invoice_issued', target_type: 'invoice', target_id: invoiceId,
        target_name: result.data.invoice_number || result.data.patient_name || 'Invoice', user_id: user.id,
        user_name: user.email || 'User', details: 'Issued from invoice actions', old_value: 'draft', new_value: 'sent' });
      onIssued();
      toast.success('Invoice issued');
    } catch { toast.error('Could not issue the invoice. Please try again.'); }
    finally { setBusy(false); }
  }}><CheckCircle className="w-3 h-3 mr-2" />{busy ? 'Issuing…' : 'Issue Invoice'}</DropdownMenuItem>;
}