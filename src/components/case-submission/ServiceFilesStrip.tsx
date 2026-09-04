/**
 * ServiceFilesStrip — read-only renderer for files attached to ONE service
 * line of a case request (`case_service_attachments`, keyed by
 * case_request_id + service_index).
 *
 * The editor (CaseItemEditor) writes and manages these rows; this component
 * makes them visible again on the submitted / view-mode surface, which
 * previously only showed case-level attachments.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { FileText, ImageIcon, Paperclip } from 'lucide-react';

interface Row {
  id: string;
  file_url: string | null;
  file_name: string | null;
  file_type: string | null;
  storage_path: string;
}

function FileChip({ row }: { row: Row }) {
  const url = useAssetUrl(row.storage_path || row.file_url);
  const isImg = (row.file_type || '').startsWith('image/');
  const Icon = isImg ? ImageIcon : FileText;
  return (
    <a
      href={url || undefined}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2 rounded border border-border/60 bg-muted/20 px-2 py-1 text-xs hover:bg-muted/40 max-w-[220px]"
      title={row.file_name || 'File'}
    >
      {isImg && url ? (
        <img src={url} alt={row.file_name || 'Attachment'} className="h-8 w-8 rounded object-cover" loading="lazy" />
      ) : (
        <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
      )}
      <span className="truncate">{row.file_name || 'File'}</span>
    </a>
  );
}

export default function ServiceFilesStrip({
  caseRequestId,
  serviceIndex,
}: {
  caseRequestId?: string | null;
  serviceIndex: number;
}) {
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    if (!caseRequestId) { setRows([]); return; }
    let cancelled = false;
    supabase
      .from('case_service_attachments')
      .select('id, file_url, file_name, file_type, storage_path')
      .eq('case_request_id', caseRequestId)
      .eq('service_index', serviceIndex)
      .order('created_at', { ascending: true })
      .limit(50)
      .then(({ data }) => { if (!cancelled) setRows((data || []) as Row[]); });
    return () => { cancelled = true; };
  }, [caseRequestId, serviceIndex]);

  if (!caseRequestId || rows.length === 0) return null;

  return (
    <div className="space-y-1">
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground flex items-center gap-1">
        <Paperclip className="h-3 w-3" /> Service files ({rows.length})
      </span>
      <div className="flex flex-wrap gap-2">
        {rows.map(r => <FileChip key={r.id} row={r} />)}
      </div>
    </div>
  );
}
