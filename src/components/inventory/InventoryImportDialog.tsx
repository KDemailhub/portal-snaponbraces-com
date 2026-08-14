import { useRef, useState } from 'react';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Upload, FileSpreadsheet, Download, Check, AlertCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { parseCsvRecords, downloadCsv } from '@/lib/csv';

const HEADERS = ['name', 'category', 'unit', 'current_stock', 'min_stock', 'cost_per_unit', 'supplier', 'notes'] as const;
const TEMPLATE = [
  HEADERS.join(','),
  'Composite Syringe A2,material,syringe,12,4,850,Dental Avenue,Light cure',
  'Local Anesthetic Cartridge,consumable,cartridge,40,10,35,GenericPharma,Lidocaine 2%',
  'Disposable Burs,consumable,pcs,150,30,15,SupplierX,Single-use',
].join('\n');

interface Row { name: string; category: string; unit: string; current_stock: number; min_stock: number; cost_per_unit: number; supplier?: string; notes?: string }

interface Props { onImported?: () => void }

export default function InventoryImportDialog({ onImported }: Props) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const { busy: importing, run } = useSubmitGuard();
  const [result, setResult] = useState<{ success: number; failed: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const downloadTemplate = () => {
    downloadCsv('inventory_template.csv', TEMPLATE);
  };

  const parseCsv = (text: string): Row[] => {
    const { records } = parseCsvRecords(text);
    const out: Row[] = [];
    for (const r of records) {
      if (!r.name) continue;
      out.push({
        name: r.name,
        category: r.category || 'material',
        unit: r.unit || 'pcs',
        current_stock: parseFloat(r.current_stock) || 0,
        min_stock: parseFloat(r.min_stock) || 0,
        cost_per_unit: parseFloat(r.cost_per_unit) || 0,
        supplier: r.supplier || undefined,
        notes: r.notes || undefined,
      });
    }
    return out;
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCsv(reader.result as string);
      setRows(parsed);
      setResult(null);
      if (parsed.length === 0) toast.error('No valid rows found. Check column headers.');
    };
    reader.readAsText(file);
  };

  const doImport = () => run(async () => {
    if (rows.length === 0) return;
    let ok = 0, fail = 0;
    // chunk into batches of 100
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100).map(r => ({
        name: r.name,
        category: r.category,
        unit: r.unit,
        current_stock: r.current_stock,
        min_stock: r.min_stock,
        cost_per_unit: r.cost_per_unit,
        supplier: r.supplier || null,
        notes: r.notes || null,
      }));
      const { error } = await supabase.from('inventory_items').insert(chunk);
      if (error) fail += chunk.length; else ok += chunk.length;
    }
    setResult({ success: ok, failed: fail });
    if (ok > 0) { toast.success(`Imported ${ok} item${ok === 1 ? '' : 's'}`); onImported?.(); }
    if (fail > 0) toast.error(`Failed to import ${fail} row${fail === 1 ? '' : 's'}`);
  });

  const reset = () => { setRows([]); setResult(null); if (fileRef.current) fileRef.current.value = ''; };

  return (
    <Dialog open={open} onOpenChange={o => { setOpen(o); if (!o) reset(); }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Upload className="h-4 w-4" /> Import
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Bulk Import Inventory</DialogTitle>
          <DialogDescription>
            Upload a CSV with columns: {HEADERS.join(', ')}. Decimal stock values are allowed.
          </DialogDescription>
        </DialogHeader>

        <div className="py-2 space-y-4">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={downloadTemplate} className="gap-1.5">
              <Download className="h-3.5 w-3.5" /> Download template
            </Button>
            <span className="text-xs text-muted-foreground">inventory_template.csv (3 sample rows)</span>
          </div>

          {rows.length === 0 ? (
            <div
              className="border-2 border-dashed rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 transition-colors"
              onClick={() => fileRef.current?.click()}
            >
              <FileSpreadsheet className="h-10 w-10 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">Click to upload CSV file</p>
              <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleFile} />
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <Badge variant="secondary">{rows.length} row{rows.length === 1 ? '' : 's'} ready</Badge>
                <Button variant="ghost" size="sm" onClick={reset}>Clear</Button>
              </div>
              <ScrollArea className="h-[260px] border rounded-lg">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead><TableHead>Cat</TableHead><TableHead>Unit</TableHead>
                      <TableHead>Stock</TableHead><TableHead>Min</TableHead><TableHead>Cost</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-medium">{r.name}</TableCell>
                        <TableCell className="text-muted-foreground capitalize">{r.category}</TableCell>
                        <TableCell className="text-muted-foreground">{r.unit}</TableCell>
                        <TableCell>{r.current_stock}</TableCell>
                        <TableCell>{r.min_stock}</TableCell>
                        <TableCell>{r.cost_per_unit}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollArea>
              {result && (
                <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50">
                  {result.failed === 0
                    ? <Check className="h-4 w-4 text-success" />
                    : <AlertCircle className="h-4 w-4 text-warning" />}
                  <span className="text-sm">Imported {result.success} of {rows.length}{result.failed > 0 && ` (${result.failed} failed)`}</span>
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
          {rows.length > 0 && !result && (
            <SubmitButton onClick={doImport} busy={importing} busyLabel={`Importing ${rows.length} item${rows.length === 1 ? '' : 's'}…`}>
              {`Import ${rows.length} item${rows.length === 1 ? '' : 's'}`}
            </SubmitButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}