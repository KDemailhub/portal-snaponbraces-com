/**
 * OutsourceDialog — admin/coordinator picks a vendor and drafts a production-request
 * email. Calls approve_device_lot_production with vendor info, which creates the
 * vendor_order + logs an outbound communication.
 */
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { Send } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { approveDeviceLotProduction } from '@/services/device-lots';
import { useSubmitGuard } from '@/lib/submit-guard';
import { SubmitButton } from '@/components/ui/submit-button';

interface VendorOption {
  id: string;
  entity_name: string;
  email: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  lotId: string;
  deviceLabel: string;
  onSuccess?: () => void;
}

export default function OutsourceDialog({ open, onOpenChange, lotId, deviceLabel, onSuccess }: Props) {
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [vendorId, setVendorId] = useState<string>('');
  const [vendorName, setVendorName] = useState('');
  const [vendorEmail, setVendorEmail] = useState('');
  const [message, setMessage] = useState(`Please produce ${deviceLabel} for our patient. Confirm receipt and ETA at your earliest.`);
  const { busy: submitting, stage, run } = useSubmitGuard();

  useEffect(() => {
    if (!open) return;
    (async () => {
      const { data } = await supabase
        .from('settings_entities')
        .select('id, entity_name, email')
        .eq('is_deleted', false)
        .in('entity_type', ['vendor', 'lab', 'supplier'])
        .order('entity_name');
      setVendors((data ?? []) as VendorOption[]);
    })();
  }, [open]);

  const handleVendorPick = (id: string) => {
    setVendorId(id);
    const v = vendors.find((x) => x.id === id);
    if (v) {
      setVendorName(v.entity_name);
      setVendorEmail(v.email || '');
    }
  };

  const handleSubmit = () => run(async (setStage) => {
    if (!vendorName.trim()) {
      toast({ title: 'Vendor name required', variant: 'destructive' });
      return;
    }
    setStage('Sending to vendor…');
    try {
      await approveDeviceLotProduction({
        lot_id: lotId,
        vendor_name: vendorName.trim(),
        vendor_email: vendorEmail.trim() || undefined,
        vendor_message: message,
        vendor_entity_id: vendorId || undefined,
      });
      toast({ title: 'Outsourced', description: `Request sent to ${vendorName}.` });
      onOpenChange(false);
      onSuccess?.();
    } catch (e: any) {
      toast({ title: 'Failed', description: e.message, variant: 'destructive' });
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Outsource production</DialogTitle>
          <DialogDescription>
            Send this lot to an external vendor. The request is logged in the patient
            communications and a tracking entry is created.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {vendors.length > 0 && (
            <div>
              <Label className="text-xs">Pick from CRM</Label>
              <Select value={vendorId} onValueChange={handleVendorPick}>
                <SelectTrigger><SelectValue placeholder="Select vendor…" /></SelectTrigger>
                <SelectContent>
                  {vendors.map((v) => (
                    <SelectItem key={v.id} value={v.id}>{v.entity_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div>
            <Label className="text-xs">Vendor name *</Label>
            <Input value={vendorName} onChange={(e) => setVendorName(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Vendor email</Label>
            <Input type="email" value={vendorEmail} onChange={(e) => setVendorEmail(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Message</Label>
            <Textarea rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>Cancel</Button>
          <SubmitButton busy={submitting} stage={stage} onClick={handleSubmit}>
            <Send className="h-4 w-4 mr-1" />
            Send request
          </SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
