/**
 * OutsourceDialog — send a device lot to an external vendor.
 *
 * The vendor must be a first-class entity record (Settings → Vendors).
 * Name/email come FROM the entity — free-typing is not allowed, so every
 * vendor order is anchored to CRM + Circle infrastructure.
 *
 * HONESTY: no email/message is dispatched on submit. The vendor order is
 * created in 'ready_to_send' state and the logged communication says so.
 */
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { toast } from '@/hooks/use-toast';
import SubmitButton from '@/components/ui/submit-button';
import { supabase } from '@/integrations/supabase/client';
import { approveDeviceLotProduction } from '@/services/device-lots';

interface Props {
  lotId: string;
  deviceLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

interface VendorEntity { id: string; entity_name: string; email: string | null; }

export default function OutsourceDialog({ lotId, deviceLabel, open, onOpenChange, onSuccess }: Props) {
  const [entities, setEntities] = useState<VendorEntity[]>([]);
  const [vendorId, setVendorId] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [vendorEmail, setVendorEmail] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    // Vendors are first-class entities (fifth type).
    supabase.from('settings_entities').select('id, entity_name, email')
      .eq('entity_type', 'vendor')
      .eq('is_deleted', false)
      .order('entity_name')
      .limit(200)
      .then(({ data }) => setEntities((data ?? []) as VendorEntity[]));
  }, [open]);

  const pickEntity = (id: string) => {
    setVendorId(id);
    if (!id) { setVendorName(''); setVendorEmail(''); return; }
    const e = entities.find((x) => x.id === id);
    setVendorName(e?.entity_name ?? '');
    setVendorEmail(e?.email ?? '');
  };

  const submit = async () => {
    if (!vendorId) {
      toast({ title: 'Pick a vendor record', description: 'Outsourcing requires a vendor entity (Settings → Vendors).', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      await approveDeviceLotProduction({
        lot_id: lotId,
        vendor_name: vendorName,
        vendor_email: vendorEmail.trim() || undefined,
        vendor_message: message.trim() || undefined,
        vendor_entity_id: vendorId,
      });
      toast({
        title: 'Production approved',
        description: 'Order logged as Ready to send — no message has been dispatched. Contact the vendor directly, then confirm in the tracking panel.',
      });
      onOpenChange(false);
      setVendorId(''); setVendorName(''); setVendorEmail(''); setMessage('');
      onSuccess?.();
    } catch (e: any) {
      toast({ title: 'Approve failed', description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Outsource: {deviceLabel}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Vendor record *</Label>
            <SearchableSelect
              value={vendorId}
              onValueChange={pickEntity}
              options={[
                ...entities.map((e) => ({ value: e.id, label: String(e.entity_name) })),
              ]}
              placeholder="Pick a vendor…"
            />
            <p className="text-[11px] text-muted-foreground">
              Vendors are managed under Settings → Vendors. Add the record there first if it is missing.
            </p>
          </div>
          {vendorId && (
            <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs space-y-0.5">
              <div><span className="text-muted-foreground">Name:</span> <span className="font-medium">{vendorName}</span></div>
              <div><span className="text-muted-foreground">Email:</span> <span className="font-medium">{vendorEmail || '—'}</span></div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Message for vendor (optional)</Label>
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              placeholder="Instructions, shade, materials, deadline…"
            />
          </div>
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-400">
            Approving logs the order as <strong>Ready to send</strong>. No email is sent automatically — contact the vendor yourself, then mark it sent in the tracking panel.
          </div>
          <SubmitButton
            onClick={submit}
            disabled={saving || !vendorId}
            className="w-full"
            busyLabel="Approving…"
          >
            Approve &amp; create vendor order
          </SubmitButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
