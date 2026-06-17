/**
 * CatalogueEditSheet — right-side sheet that embeds PresetForms (or links out
 * for kinds that have their own dedicated editor: inventory items, consent
 * templates). Lets the Catalogue page act as the single CRUD surface for every
 * managed list, so users don't get bounced to a separate Preset Forms page.
 */
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import PresetForms from '@/pages/PresetForms';
import type { CatalogKind } from '@/lib/catalog-xlsx';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import TerminologyEditForm from './TerminologyEditForm';

/** CatalogKind → PresetForms tab slug. Kinds not mapped use their own editor. */
const KIND_TO_PRESET_TAB: Partial<Record<CatalogKind, string>> = {
  procedure: 'procedure',
  icd10: 'icd10',
  service: 'request_type',
  fee: 'fee',
  tax: 'tax',
  discount: 'discount',
  request_type: 'request_type',
  work_order: 'work_order',
  plan_preset: 'plan_preset',
  expense_item: 'expense_item',
  tag: 'tag',
};

const KIND_LABELS: Record<CatalogKind, string> = {
  icd10: 'Diagnosis (ICD-10)',
  procedure: 'Procedure (CDT)',
  service: 'Service',
  fee: 'Fee',
  tax: 'Tax',
  discount: 'Discount',
  request_type: 'Request type',
  work_order: 'Work order',
  plan_preset: 'Plan preset',
  expense_item: 'Expense item',
  tag: 'Tag',
  item: 'Inventory item',
  consent: 'Consent template',
  procedure_bom: 'Procedure BOM',
  terminology: 'Terminology',
};

interface Props {
  kind: CatalogKind;
  editId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}

export default function CatalogueEditSheet({ kind, editId, open, onOpenChange, onSaved }: Props) {
  const presetTab = KIND_TO_PRESET_TAB[kind];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-2xl overflow-y-auto p-0">
        <SheetHeader className="px-4 pt-4 pb-2 border-b sticky top-0 bg-background z-10">
          <SheetTitle className="text-base">
            {editId ? 'Edit' : 'Add'} {KIND_LABELS[kind]}
          </SheetTitle>
          <SheetDescription className="text-[11px]">
            Changes here update the live Catalogue and every module that consumes this list.
          </SheetDescription>
        </SheetHeader>
        <div className="p-3">
          {presetTab ? (
            <PresetForms
              embed
              initialTab={presetTab}
              initialEditId={editId}
              onSaved={() => { onSaved?.(); onOpenChange(false); }}
            />
          ) : kind === 'item' ? (
            <div className="space-y-3 text-sm">
              <p>Inventory items have a dedicated editor with stock, vendor, and unit fields.</p>
              <Button asChild size="sm" className="gap-1">
                <Link to="/inventory" onClick={() => onOpenChange(false)}>
                  <ExternalLink className="h-3.5 w-3.5" /> Open Inventory
                </Link>
              </Button>
            </div>
          ) : kind === 'consent' ? (
            <div className="space-y-3 text-sm">
              <p>Consent templates have a dedicated editor with HTML preview and placeholders.</p>
              <Button asChild size="sm" className="gap-1">
                <Link to="/consent-forms" onClick={() => onOpenChange(false)}>
                  <ExternalLink className="h-3.5 w-3.5" /> Open Consent Forms
                </Link>
              </Button>
            </div>
          ) : kind === 'terminology' ? (
            <TerminologyEditForm
              editId={editId}
              onSaved={() => { onSaved?.(); onOpenChange(false); }}
              onCancel={() => onOpenChange(false)}
            />
          ) : (
            <div className="text-sm text-muted-foreground">No inline editor for this kind.</div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}