/**
 * Knowledge Engine Service (Bimodal Agentic — M1 stub)
 * Read-only helpers for the isolated AI brain. The actual ingestion
 * + query happen in the `kb-ingest` and `kb-query` edge functions
 * (Milestone 2). These helpers stay strictly inside kb_* tables —
 * they MUST NEVER join to patient/clinical data.
 */
import { supabase } from '@/integrations/supabase/client';

export async function listKbDocuments(limit = 50) {
  const { data } = await supabase
    .from('kb_documents')
    .select('id, title, status, source_type, summary, created_at, processed_at, file_url, mime_type')
    .order('created_at', { ascending: false })
    .limit(limit);
  return data ?? [];
}

export async function getKbDocument(id: string) {
  const { data } = await supabase.from('kb_documents').select('*').eq('id', id).single();
  return data;
}

export async function getKbTags(docId: string) {
  const { data } = await supabase
    .from('kb_tags')
    .select('tag, confidence')
    .eq('doc_id', docId)
    .order('confidence', { ascending: false });
  return data ?? [];
}
