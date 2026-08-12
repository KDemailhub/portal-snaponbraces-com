import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import RichTextView from '@/components/RichTextView';

interface FeasibilityData {
  complexity?: string;
  extractionType?: string;
  upperArch?: string;
  lowerArch?: string;
  upperAlignersCount?: string | number;
  lowerAlignersCount?: string | number;
  upperOvercorrectionStages?: string | number;
  lowerOvercorrectionStages?: string | number;
  iprUpper?: string;
  iprLower?: string;
  attachmentUpper?: string;
  attachmentLower?: string;
  notes?: string;
}

interface FeasibilityCardProps {
  data: FeasibilityData;
  caption?: string | null;
}

const ValueCell = ({ value, type }: { value?: string | number; type?: 'status' | 'yesno' | 'number' }) => {
  if (value === undefined || value === null || value === '') return <span className="text-muted-foreground">—</span>;
  const str = String(value).toUpperCase();

  let colorClass = 'text-foreground font-semibold';
  if (type === 'status') {
    if (str.includes('NOT') || str.includes('NO')) colorClass = 'text-destructive dark:text-destructive font-semibold';
    else if (str.includes('FEASIBLE') || str.includes('YES')) colorClass = 'text-success dark:text-success font-semibold';
  } else if (type === 'yesno') {
    if (str === 'YES') colorClass = 'text-success dark:text-success font-semibold';
    else if (str === 'NO') colorClass = 'text-destructive dark:text-destructive font-semibold';
  }

  return <span className={colorClass}>{value}</span>;
};

const ArchTable = ({ title, rows }: { title: string; rows: { label: string; value?: string | number; type?: 'status' | 'yesno' | 'number' }[] }) => {
  const visibleRows = rows.filter(r => r.value !== undefined && r.value !== null && r.value !== '');
  if (visibleRows.length === 0) return null;

  return (
    <div className="flex-1 min-w-0">
      <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 px-1">{title}</div>
      <div className="border border-border rounded-lg overflow-hidden">
        {visibleRows.map((row, i) => (
          <div
            key={row.label}
            className={`flex items-center justify-between px-3 py-2 text-sm ${i < visibleRows.length - 1 ? 'border-b border-border/50' : ''} ${i % 2 === 0 ? 'bg-muted/20' : ''}`}
          >
            <span className="text-muted-foreground">{row.label}</span>
            <ValueCell value={row.value} type={row.type} />
          </div>
        ))}
      </div>
    </div>
  );
};

export default function FeasibilityCard({ data, caption }: FeasibilityCardProps) {
  if (!data) return null;
  const d = data;

  return (
    <Card className="p-4 sm:p-5 space-y-4 print:shadow-none print:border">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h4 className="text-base font-semibold">{caption || 'Feasibility Report'}</h4>
      </div>

      {(d.complexity || d.extractionType) && (
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {d.complexity && (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Complexity:</span>
              <Badge variant="secondary" className="text-xs">{d.complexity}</Badge>
            </div>
          )}
          {d.extractionType && (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Extraction:</span>
              <span className="font-semibold">{d.extractionType}</span>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <ArchTable
          title="Upper Arch"
          rows={[
            { label: 'Feasibility', value: d.upperArch, type: 'status' },
            { label: 'Stages', value: d.upperAlignersCount, type: 'number' },
            { label: 'O/C Stages', value: d.upperOvercorrectionStages, type: 'number' },
            { label: 'IPR', value: d.iprUpper, type: 'yesno' },
            { label: 'Attachments', value: d.attachmentUpper, type: 'yesno' },
          ]}
        />
        <ArchTable
          title="Lower Arch"
          rows={[
            { label: 'Feasibility', value: d.lowerArch, type: 'status' },
            { label: 'Stages', value: d.lowerAlignersCount, type: 'number' },
            { label: 'O/C Stages', value: d.lowerOvercorrectionStages, type: 'number' },
            { label: 'IPR', value: d.iprLower, type: 'yesno' },
            { label: 'Attachments', value: d.attachmentLower, type: 'yesno' },
          ]}
        />
      </div>

      {d.notes && (
        <div className="p-3 bg-muted/40 rounded-lg text-sm text-muted-foreground">
          <RichTextView html={d.notes} />
        </div>
      )}
    </Card>
  );
}
