/**
 * CancelExitButton — standard "discard and leave" affordance for editor flows
 * (estimates, invoices, case requests, production jobs).
 *
 * Editors here historically only offered "Save draft" / "Save & publish", which
 * left users stuck on the page. This gives one consistent exit that confirms
 * before discarding when there are unsaved edits.
 */
import { useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface Props {
  /** Route to return to. Defaults to browser back. */
  to?: string;
  /** Ask for confirmation before leaving (unsaved changes present). */
  dirty?: boolean;
  label?: string;
  size?: 'sm' | 'default' | 'lg';
  className?: string;
  disabled?: boolean;
}

export default function CancelExitButton({
  to, dirty = true, label = 'Cancel', size = 'sm', className, disabled,
}: Props) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const leave = () => {
    setOpen(false);
    if (to) navigate(to);
    else navigate(-1);
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={size}
        disabled={disabled}
        className={className}
        onClick={() => (dirty ? setOpen(true) : leave())}
      >
        <X className="w-3.5 h-3.5 mr-1" /> {label}
      </Button>

      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Any unsaved changes on this page will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={leave}>Discard &amp; exit</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
