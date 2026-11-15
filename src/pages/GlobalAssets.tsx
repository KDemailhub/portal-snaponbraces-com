import { useState, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDate } from '@/lib/utils';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useUserScope } from '@/hooks/useUserScope';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Search, Download, FileText, ImageIcon, Film, Eye, EyeOff, LayoutGrid, List, Trash2, CheckSquare, Share2, Star, Play } from 'lucide-react';
import { isSystemTag } from '@/lib/tag-presets';
import { TagManagerSheet } from '@/components/assets/TagManagerSheet';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { format } from 'date-fns';
import { toast } from 'sonner';
import FilePreviewModal, { PreviewFile } from '@/components/FilePreviewModal';
import { SignedImage } from '@/components/SignedImage';
import { SignedVideo } from '@/components/SignedVideo';
import { useAssetPolicy } from '@/hooks/useAssetPolicy';
import { resolveAssetAccess } from '@/lib/asset-access';
import { resolveMediaUrl } from '@/lib/media-utils';
import { Lock } from 'lucide-react';
import { getAssetUrl } from '@/lib/asset-url';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { prefixDownloadName } from '@/lib/capture-naming';
import JSZip from 'jszip';

interface AssetRow {
  id: string;
  file_url: string;
  file_type: string;
  category: string;
  original_name?: string;
  is_viewable: boolean;
  is_downloadable: boolean;
  created_at: string;
  file_size?: number;
  patient_name?: string;
  patient_id?: string | null;
  source: string;
  source_detail?: string;
  tags?: string[];
  uploaded_by?: string | null;
  is_thumbnail?: boolean;
}

const CATEGORIES = ['All', 'Photo', 'X-Ray', 'STL', 'Video', 'Document', 'Audio', 'Other', 'Plan Section', 'Case Attachment'];

function AssetPdfTile({ src }: { src: string }) {
  const url = useAssetUrl(src);
  if (!url) return <FileText className="w-10 h-10 text-muted-foreground" />;
  return (
    <object data={`${url}#toolbar=0&navpanes=0&view=FitH`} type="application/pdf" className="w-full h-full pointer-events-none">
      <FileText className="w-10 h-10 text-muted-foreground" />
    </object>
  );
}

function inferAssetFileType(fileType: string | null | undefined, fileUrl: string | null | undefined, name?: string, tags?: string[], category?: string): string {
  const current = (fileType || '').toLowerCase();
  if (current && current !== 'application/octet-stream') return fileType || current;
  const probe = `${fileUrl || ''} ${name || ''} ${(tags || []).join(' ')} ${category || ''}`.toLowerCase();
  if (/\.(jpe?g|png|gif|webp|heic|bmp|svg)(\?|#|$|\s)/.test(probe)) return probe.includes('.png') ? 'image/png' : probe.includes('.webp') ? 'image/webp' : 'image/jpeg';
  if (/\.(mp4|m4v)(\?|#|$|\s)/.test(probe) || /\bvideo\b/.test(probe)) return 'video/mp4';
  if (/\.webm(\?|#|$|\s)/.test(probe)) return 'video/webm';
  if (/\.mov(\?|#|$|\s)/.test(probe)) return 'video/quicktime';
  if (/\.(mp3|m4a|wav|ogg|aac)(\?|#|$|\s)/.test(probe) || /\baudio\b/.test(probe)) return 'audio/mpeg';
  if (/\.pdf(\?|#|$|\s)/.test(probe)) return 'application/pdf';
  return fileType || 'application/octet-stream';
}

export default function GlobalAssets() {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { canAccessPatient, loading: scopeLoading } = useUserScope();
  const { policy } = useAssetPolicy();
  const qc = useQueryClient();
  // Per-asset gating happens in render. This is only used for the modal default
  // before a file is selected; the real values are computed below.
  const [previewAccess, setPreviewAccess] = useState<{ allowDownload: boolean; mustWatermark: boolean }>({ allowDownload: false, mustWatermark: true });

  /** Open the preview modal with policy-aware download/watermark flags computed for this asset. */
  const openPreview = (asset: AssetRow) => {
    const access = resolveAssetAccess({ uploaded_by: asset.uploaded_by }, user?.id, policy, isAdmin);
    setPreviewAccess({
      // Honor admin-controlled is_downloadable too.
      allowDownload: access.canDownload && (asset.is_downloadable ?? true),
      mustWatermark: access.mustWatermark,
    });
    setPreviewFile({
      name: asset.original_name || asset.category,
      url: asset.file_url,
      type: asset.file_type,
      size: asset.file_size || 0,
    });
  };
  const [renderLimit, setRenderLimit] = useState(60);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('All');
  const [previewFile, setPreviewFile] = useState<PreviewFile | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [deleteTarget, setDeleteTarget] = useState<AssetRow | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [filterTag, setFilterTag] = useState('All');
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');
  const [bulkTagOpen, setBulkTagOpen] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [allTags, setAllTags] = useState<string[]>([]);
  /** Bulk permission flip confirmation ('viewable' | 'downloadable'). */
  const [bulkFlag, setBulkFlag] = useState<null | 'viewable' | 'downloadable'>(null);
  const [bulkDownloadOpen, setBulkDownloadOpen] = useState(false);
  const [downloadPrefix, setDownloadPrefix] = useState('');
  const [downloading, setDownloading] = useState(false);

  const isDeletable = (id: string) => !id.startsWith('section-') && !id.startsWith('case-');

  const permanentDeleteOne = async (asset: AssetRow) => {
    if (!isDeletable(asset.id)) return;
    try {
      const url = new URL(asset.file_url);
      const pathMatch = url.pathname.match(/\/object\/public\/case-files\/(.+)/);
      if (pathMatch) {
        await supabase.storage.from('case-files').remove([decodeURIComponent(pathMatch[1])]);
      }
    } catch { /* URL parse error */ }
    await supabase.from('assets').delete().eq('id', asset.id);
  };

  const permanentDeleteAsset = async () => {
    if (!deleteTarget) return;
    await permanentDeleteOne(deleteTarget);
    setAssets(prev => prev.filter(a => a.id !== deleteTarget.id));
    setSelectedIds(prev => { const n = new Set(prev); n.delete(deleteTarget.id); return n; });
    setDeleteTarget(null);
    toast.success('File permanently deleted. Any report that used it will show that it is missing.');
  };

  const bulkDelete = async () => {
    const toDelete = [...selectedIds].filter(isDeletable);
    if (toDelete.length === 0) return;
    let count = 0;
    for (const id of toDelete) {
      const asset = assets.find(a => a.id === id);
      if (asset) {
        await permanentDeleteOne(asset);
        count++;
      }
    }
    setAssets(prev => prev.filter(a => !toDelete.includes(a.id)));
    setSelectedIds(new Set());
    setBulkDeleteOpen(false);
    toast.success(`${count} asset${count !== 1 ? 's' : ''} permanently deleted.`);
  };

  const shareToCompanion = async (asset: AssetRow) => {
    if (!asset.patient_id) { toast.error('This file is not linked to a project.'); return; }
    // Derive kind + mime so the companion portal renders the correct media element.
    const lower = (asset.original_name || asset.file_url || '').toLowerCase();
    const kind =
      /\.(jpg|jpeg|png|gif|webp|heic|bmp|svg)(\?|$)/.test(lower) ? 'image' :
      /\.(mp4|mov|webm|m4v|avi)(\?|$)/.test(lower) ? 'video' :
      /\.(mp3|m4a|wav|ogg|aac)(\?|$)/.test(lower) ? 'audio' :
      /\.(pdf)(\?|$)/.test(lower) ? 'pdf' : 'other';
    // Extract a clean storage path so the portal edge function can mint a signed URL.
    const m = (asset.file_url || '').match(/\/object\/(?:public|sign)\/case-files\/([^?]+)/i);
    const storage_path = m ? decodeURIComponent(m[1]) : (asset.file_url || null);
    const { error } = await supabase.from('patient_companion_records').insert({
      patient_id: asset.patient_id,
      title: asset.original_name || asset.category,
      description: `${asset.source}${asset.source_detail ? ` · ${asset.source_detail}` : ''}`,
      file_url: asset.file_url,
      storage_path,
      kind,
      mime_type: null,
      asset_id: asset.id,
      shared_by: user?.id || null,
      shared_at: new Date().toISOString(),
    } as any);
    if (error) toast.error(`Could not share: ${error.message}`);
    else toast.success('Shared to companion portal.');
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  // Cached, parallelized fetch via react-query — instant on revisit.
  const { data: cached, isLoading, error: assetsError, refetch: refetchAssets } = useQuery({
    queryKey: ['global-assets', user?.id || 'anon', isAdmin],
    enabled: !scopeLoading,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: fetchAssets,
  });
  const loading = isLoading || scopeLoading;


  useEffect(() => {
    if (cached) {
      setAssets(cached.rows);
      setAllTags(cached.tags);
    }
  }, [cached]);

  async function fetchAssets(): Promise<{ rows: AssetRow[]; tags: string[] }> {
    const allAssets: AssetRow[] = [];

    // Kick off the three top-level sources in parallel + cap rows.
    const [assetRes, sectionRes, caseRes] = await Promise.all([
      supabase.from('assets').select('*').eq('is_deleted', false)
        .order('created_at', { ascending: false }).limit(500),
      supabase.from('plan_sections')
        .select('id, section_type, file_url, created_at, plan_id, data_json')
        .order('created_at', { ascending: false })
        .limit(600),
      supabase.from('case_requests')
        .select('id, patient_name, request_type, attachments, created_at, patient_id, user_id')
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })
        .limit(300),
    ]);
    // A refused/failed read must surface, not render as an empty gallery.
    if (assetRes.error) throw assetRes.error;
    const assetData = assetRes.data;
    const sections = sectionRes.data;
    const caseReqs = caseRes.data;


    if (assetData) {
      const caseIds = [...new Set(assetData.map(a => a.case_id).filter((c): c is string => !!c))];
      let patientMap: Record<string, string> = {};
      let scopedCaseIds = new Set<string>();
      if (caseIds.length > 0) {
        const { data: patients } = await supabase.from('patients').select('id, patient_name, clinic_name, doctor_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id').in('id', caseIds);
        const scopedPatients = isAdmin ? (patients || []) : (patients || []).filter(p => canAccessPatient(p));
        scopedPatients.forEach(p => { patientMap[p.id] = p.patient_name; scopedCaseIds.add(p.id); });
      }
      // Project-less files are only listed for the person who uploaded them —
      // otherwise the gallery lists files whose storage read is refused.
      const scopedAssetData = isAdmin
        ? assetData
        : assetData.filter(a => a.case_id
            ? scopedCaseIds.has(a.case_id)
            : !!user?.id && (a as any).uploaded_by === user.id);
      scopedAssetData.forEach(a => {
        const assetTags = (a as any).tags || [];
        allAssets.push({
          id: a.id,
          file_url: a.file_url,
          file_type: inferAssetFileType(a.file_type, a.file_url, a.original_name || undefined, assetTags, a.category || undefined),
          category: a.category || 'Other',
          original_name: a.original_name || undefined,
          is_viewable: a.is_viewable ?? true,
          is_downloadable: a.is_downloadable ?? true,
          created_at: a.created_at,
          file_size: a.file_size || undefined,
          patient_name: patientMap[a.case_id!] || 'Unknown',
          patient_id: a.case_id || null,
          source: 'Asset',
          tags: assetTags,
          uploaded_by: (a as any).uploaded_by || null,
          is_thumbnail: (a as any).is_thumbnail || false,
        });
      });
    }

    // 2. Plan sections (already fetched above in parallel)
    if (sections && sections.length > 0) {
      const planIds = [...new Set(sections.map(s => s.plan_id))];
      const { data: plans } = await supabase.from('treatment_plans').select('id, plan_name, phase_id').in('id', planIds);
      const phaseIds = [...new Set((plans || []).map(p => p.phase_id))];
      const { data: phases } = phaseIds.length > 0
        ? await supabase.from('phases').select('id, patient_id, phase_name').in('id', phaseIds)
        : { data: [] };
      const patientIds = [...new Set((phases || []).map(p => p.patient_id))];
      const { data: patients } = patientIds.length > 0
        ? await supabase.from('patients').select('id, patient_name, clinic_name, doctor_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id').in('id', patientIds)
        : { data: [] };
      const scopedSectionPatients = isAdmin ? (patients || []) : (patients || []).filter(p => canAccessPatient(p));
      const scopedSectionPatientIds = new Set(scopedSectionPatients.map(p => p.id));

      const planMap: Record<string, any> = {};
      (plans || []).forEach(p => { planMap[p.id] = p; });
      const phaseMap: Record<string, any> = {};
      (phases || []).forEach(p => { phaseMap[p.id] = p; });
      const patMap: Record<string, string> = {};
      scopedSectionPatients.forEach(p => { patMap[p.id] = p.patient_name; });

      // Collect asset-tracked media keys to avoid duplicates from plan_sections
      const assetMediaKeys = new Set<string>();
      (assetData || []).forEach(a => {
        if (a.related_id?.startsWith('media:')) assetMediaKeys.add(a.related_id);
      });

      sections.forEach(s => {
        const resolvedUrl = resolveMediaUrl(s as any);
        if (!resolvedUrl) return;
        // Skip blob URLs and sections already tracked via assets table
        if (resolvedUrl.startsWith('blob:')) return;
        // Skip if this section's media is already tracked via assets table (by media_key)
        const sDataJson = s as any;
        const mediaKey = sDataJson.data_json?.media_key;
        if (mediaKey && assetMediaKeys.has(`media:${mediaKey}`)) return;

        const plan = planMap[s.plan_id];
        const phase = plan ? phaseMap[plan.phase_id] : null;
        if (phase && !scopedSectionPatientIds.has(phase.patient_id)) return;
        const patName = phase ? patMap[phase.patient_id] : 'Unknown';
        const ext = resolvedUrl.split('?')[0].split('#')[0].split('.').pop()?.toLowerCase() || '';
        const ftype = ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext) ? 'image/' + (ext === 'jpg' ? 'jpeg' : ext)
          : ext === 'mov' ? 'video/quicktime'
          : ['mp4', 'webm'].includes(ext) ? 'video/' + ext
          : ['stl'].includes(ext) ? 'model/stl'
          : ['mp3', 'wav', 'ogg'].includes(ext) ? 'audio/' + ext
          : 'application/octet-stream';

        allAssets.push({
          id: `section-${s.id}`,
          file_url: resolvedUrl,
          file_type: ftype,
          category: 'Plan Section',
          original_name: `${s.section_type} — ${plan?.plan_name || 'Plan'}`,
          is_viewable: true,
          is_downloadable: true,
          created_at: s.created_at,
          patient_name: patName,
          patient_id: phase?.patient_id || null,
          source: 'Plan',
          source_detail: `${phase?.phase_name || ''} → ${plan?.plan_name || ''}`,
        });
      });
    }

    // 3. Case requests (already fetched above in parallel)
    // Only list attachments whose project the viewer can actually reach — the
    // same predicate that signs the file. Otherwise the gallery shows files
    // that fail to open ("Unknown (Project)" with a refused preview).
    if (caseReqs) {
      let reachableCaseReqIds = new Set<string>(caseReqs.map(cr => cr.id));
      if (!isAdmin) {
        const crPatientIds = [...new Set(caseReqs.map(cr => (cr as any).patient_id).filter((p): p is string => !!p))];
        const { data: crPatients } = crPatientIds.length > 0
          ? await supabase.from('patients').select('id, patient_name, clinic_name, doctor_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id').in('id', crPatientIds)
          : { data: [] as any[] };
        const reachablePatientIds = new Set((crPatients || []).filter(p => canAccessPatient(p)).map(p => p.id));
        reachableCaseReqIds = new Set(
          caseReqs
            .filter(cr => {
              const pid = (cr as any).patient_id as string | null;
              if (pid) return reachablePatientIds.has(pid);
              // Not yet converted to a project: only the submitter keeps sight of it.
              return !!user?.id && (cr as any).user_id === user.id;
            })
            .map(cr => cr.id),
        );
      }
      caseReqs.forEach(cr => {
        if (!reachableCaseReqIds.has(cr.id)) return;
        const attachments = cr.attachments as any[];
        if (!Array.isArray(attachments)) return;

        attachments.forEach((att, idx) => {
          if (!att.url) return;
          allAssets.push({
            id: `case-${cr.id}-${idx}`,
            file_url: att.url,
            file_type: att.type || 'application/octet-stream',
            category: 'Case Attachment',
            original_name: att.name || `Attachment ${idx + 1}`,
            is_viewable: true,
            is_downloadable: true,
            created_at: cr.created_at,
            file_size: att.size || undefined,
            patient_name: cr.patient_name,
            source: 'Case Request',
            source_detail: cr.request_type,
          });
        });
      });
    }

    // Sort all by date desc
    allAssets.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const tagSet = new Set<string>();
    allAssets.forEach(a => (a.tags || []).forEach(t => tagSet.add(t)));
    return { rows: allAssets, tags: [...tagSet].sort() };
  }

  /** Toggle this asset as the pinned project thumbnail. Trigger clears siblings. */
  const toggleThumbnail = async (asset: AssetRow) => {
    if (!isDeletable(asset.id) || !asset.patient_id) return;
    const next = !asset.is_thumbnail;
    const { error } = await supabase.from('assets').update({ is_thumbnail: next } as any).eq('id', asset.id);
    if (error) { toast.error(error.message); return; }
    setAssets(prev => prev.map(a => {
      if (a.id === asset.id) return { ...a, is_thumbnail: next };
      // When pinning, clear siblings on the same project.
      if (next && a.patient_id === asset.patient_id) return { ...a, is_thumbnail: false };
      return a;
    }));
    qc.invalidateQueries({ queryKey: ['entity-thumbnails'] });
    toast.success(next ? 'Set as project thumbnail' : 'Unpinned thumbnail');
  };

  // Tag visibility: hide noisy system/auto-id tags from the visible UI for
  // everyone. Admins can still find those assets via the search box because
  // filtering/search continues to use the full tag array.
  const visibleAllTags = useMemo(
    () => allTags.filter(t => !isSystemTag(t)),
    [allTags],
  );
  const filterTagsForUser = (tags: string[] | undefined) =>
    (tags || []).filter(t => !isSystemTag(t));

  const filtered = useMemo(() => {
    let result = isAdmin ? assets : assets.filter(a => a.is_viewable);
    // Per-asset view gating: respect view_own / view_others.
    // Synthetic rows (section-*, case-*) have no uploaded_by — treat as "others".
    if (!isAdmin) {
      result = result.filter(a => resolveAssetAccess({ uploaded_by: a.uploaded_by }, user?.id, policy, false).canView);
    }
    if (search) {
      const q = search.toLowerCase();
      result = result.filter(a =>
        (a.original_name || '').toLowerCase().includes(q) ||
        (a.patient_name || '').toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.source.toLowerCase().includes(q) ||
        (a.source_detail || '').toLowerCase().includes(q) ||
        (a.tags || []).some(t => t.toLowerCase().includes(q))
      );
    }
    if (filterCategory !== 'All') result = result.filter(a => a.category === filterCategory);
    if (filterTag !== 'All') result = result.filter(a => (a.tags || []).includes(filterTag));
    return result;
  }, [assets, search, filterCategory, filterTag, isAdmin, user?.id, policy]);

  // Reset render window whenever the filtered list changes shape.
  useEffect(() => { setRenderLimit(60); }, [search, filterCategory, filterTag]);

  const visible = useMemo(() => filtered.slice(0, renderLimit), [filtered, renderLimit]);

  // Selectable = only real asset rows in the filtered list
  const selectableFiltered = useMemo(() => filtered.filter(a => isDeletable(a.id)), [filtered]);
  const allSelectableSelected = selectableFiltered.length > 0 && selectableFiltered.every(a => selectedIds.has(a.id));

  const toggleSelectAll = () => {
    if (allSelectableSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableFiltered.map(a => a.id)));
    }
  };

  /** Flip is_viewable / is_downloadable on every real asset in the current filter. */
  const applyBulkFlag = async (flag: 'viewable' | 'downloadable') => {
    const ids = filtered.filter(a => isDeletable(a.id)).map(a => a.id);
    if (ids.length === 0) return;
    const column = flag === 'viewable' ? 'is_viewable' : 'is_downloadable';
    const updatePayload = column === 'is_viewable' ? { is_viewable: true } : { is_downloadable: true };
    const { error } = await supabase.from('assets').update(updatePayload).in('id', ids);
    if (error) { toast.error(error.message); return; }
    setAssets(prev => prev.map(a => ids.includes(a.id) ? { ...a, [column]: true } : a));
    toast.success(`Marked ${ids.length} file${ids.length === 1 ? '' : 's'} ${flag}`);
  };

  /** Rows eligible for bulk download: selection when present, else the filtered set. */
  const downloadCandidates = useMemo(() => {
    const base = selectedIds.size > 0
      ? filtered.filter(a => selectedIds.has(a.id))
      : filtered;
    return base.filter(a => isDeletable(a.id));
  }, [filtered, selectedIds]);

  /** Zip the candidate files client-side, prefixing every entry's file name. */
  const runBulkDownload = async () => {
    setDownloading(true);
    const taken = new Set<string>();
    const zip = new JSZip();
    let added = 0;
    let skipped = 0;
    try {
      for (const a of downloadCandidates) {
        const access = resolveAssetAccess({ uploaded_by: a.uploaded_by }, user?.id, policy, isAdmin);
        if (!access.canDownload || a.is_downloadable === false) { skipped += 1; continue; }
        try {
          const url = await getAssetUrl(a.file_url);
          if (!url) { skipped += 1; continue; }
          const res = await fetch(url);
          if (!res.ok) { skipped += 1; continue; }
          const blob = await res.blob();
          const name = prefixDownloadName(a.original_name || `${a.category}-${a.id}`, downloadPrefix, taken);
          zip.file(name, blob);
          added += 1;
        } catch {
          skipped += 1;
        }
      }
      if (added === 0) { toast.error('Nothing could be downloaded'); return; }
      const out = await zip.generateAsync({ type: 'blob' });
      const href = URL.createObjectURL(out);
      const link = document.createElement('a');
      link.href = href;
      link.download = `${(downloadPrefix || 'assets').replace(/[^a-zA-Z0-9-_]+/g, '-')}-${format(new Date(), 'yyyyMMdd-HHmm')}.zip`;
      link.click();
      URL.revokeObjectURL(href);
      toast.success(`Downloaded ${added} file${added === 1 ? '' : 's'}${skipped ? ` · ${skipped} skipped` : ''}`);
      setBulkDownloadOpen(false);
    } finally {
      setDownloading(false);
    }
  };

  const sourceBadgeColor = (source: string) => {
    if (source === 'Plan') return 'bg-info/10 text-info';
    if (source === 'Case Request') return 'bg-warning/10 text-warning';
    return 'bg-muted text-muted-foreground';
  };

  return (
    <div className="min-h-screen bg-background">
      <main className="container mx-auto px-4 py-6">
        <PageHeader
          title="All Files"
          description="All files, plan sections, and case attachments across projects."
          breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Operations' }, { label: 'All Files' }]}
        />
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search files, patients, plans..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Select value={filterCategory} onValueChange={setFilterCategory}>
            <SelectTrigger className="w-36 h-9 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
          {allTags.length > 0 && (
            <SearchableSelect
              value={filterTag}
              onValueChange={setFilterTag}
              className="w-32 h-9 text-xs"
              placeholder="Tag"
              searchPlaceholder="Search tags…"
              options={[{ value: 'All', label: 'All Tags' }, ...visibleAllTags.map(t => ({ value: t, label: t }))]}
            />
          )}
          <div className="flex items-center border rounded-md overflow-hidden">
            <Button variant={viewMode === 'grid' ? 'secondary' : 'ghost'} size="sm" className="h-8 rounded-none" onClick={() => setViewMode('grid')}><LayoutGrid className="w-3 h-3" /></Button>
            <Button variant={viewMode === 'list' ? 'secondary' : 'ghost'} size="sm" className="h-8 rounded-none" onClick={() => setViewMode('list')}><List className="w-3 h-3" /></Button>
          </div>
          {isAdmin && (
            <div className="flex gap-1 flex-wrap">
              <Button variant="outline" size="sm" className="text-xs h-8" onClick={toggleSelectAll}>
                <CheckSquare className="w-3 h-3 mr-1" /> {allSelectableSelected ? 'Deselect All' : 'Select All'}
              </Button>
              {selectedIds.size > 0 && (
                <>
                  <Button variant="destructive" size="sm" className="text-xs h-8" onClick={() => setBulkDeleteOpen(true)}>
                    <Trash2 className="w-3 h-3 mr-1" /> Delete Selected ({selectedIds.size})
                  </Button>
                  <Button variant="outline" size="sm" className="text-xs h-8" onClick={() => setBulkTagOpen(true)}>
                    Add Tag ({selectedIds.size})
                  </Button>
                </>
              )}
              <Button
                variant="outline" size="sm" className="text-xs h-8"
                title="Let people view every file shown here"
                onClick={() => setBulkFlag('viewable')}
              >
                <Eye className="w-3 h-3 mr-1" /> Mark all viewable
              </Button>
              <Button
                variant="outline" size="sm" className="text-xs h-8"
                title="Let people download every file shown here"
                onClick={() => setBulkFlag('downloadable')}
              >
                <Eye className="w-3 h-3 mr-1" /> Mark all downloadable
              </Button>
              <Button
                variant="secondary" size="sm" className="text-xs h-8"
                onClick={() => { setDownloadPrefix(''); setBulkDownloadOpen(true); }}
                disabled={downloadCandidates.length === 0}
              >
                <Download className="w-3 h-3 mr-1" />
                Download {selectedIds.size > 0 ? `selected (${downloadCandidates.length})` : `all (${downloadCandidates.length})`}
              </Button>
            </div>
          )}
        </div>

        {/* Admin Tag Management — slide-over to avoid cluttering the page */}
        {isAdmin && allTags.length > 0 && (
          <TagManagerSheet
            allTags={allTags}
            assets={assets}
            isDeletable={isDeletable}
            onRename={(oldTag, newTag) => {
              setAssets(prev => prev.map(a => (a.tags || []).includes(oldTag)
                ? { ...a, tags: (a.tags || []).map(t => t === oldTag ? newTag : t) }
                : a
              ));
              setAllTags(prev => Array.from(new Set(prev.map(t => t === oldTag ? newTag : t))).sort());
            }}
            onDelete={(tag) => {
              setAssets(prev => prev.map(a => (a.tags || []).includes(tag)
                ? { ...a, tags: (a.tags || []).filter(t => t !== tag) }
                : a
              ));
              setAllTags(prev => prev.filter(t => t !== tag));
            }}
          />
        )}

        <p className="text-sm text-muted-foreground mb-3">{filtered.length} file{filtered.length !== 1 ? 's' : ''}{selectedIds.size > 0 ? ` • ${selectedIds.size} selected` : ''}</p>

        {loading ? (
          <p className="text-center py-10 text-muted-foreground">Loading...</p>
        ) : assetsError ? (
          <ReadFailure what="files" detail={readErrorMessage(assetsError)} onRetry={() => { void refetchAssets(); }} />
        ) : filtered.length === 0 ? (
          <Card className="p-12 text-center">
            <FileText className="w-10 h-10 text-muted-foreground/30 mx-auto mb-3" />
            <p className="text-muted-foreground">No files found</p>
          </Card>

        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {visible.map(asset => (
              <Card key={asset.id} className={`overflow-hidden group hover:shadow-md transition-shadow ${selectedIds.has(asset.id) ? 'ring-2 ring-primary' : ''}`}>
                <div
                  className="h-40 bg-muted/30 flex items-center justify-center cursor-pointer relative"
                  onClick={() => openPreview(asset)}
                >
                  {isAdmin && isDeletable(asset.id) && (
                    <div className="absolute top-2 left-2 z-10" onClick={e => e.stopPropagation()}>
                      <Checkbox
                        checked={selectedIds.has(asset.id)}
                        onCheckedChange={() => toggleSelect(asset.id)}
                      />
                    </div>
                  )}
                  {!isAdmin && !resolveAssetAccess({ uploaded_by: asset.uploaded_by }, user?.id, policy, false).canDownload && (
                    <div className="absolute top-2 right-2 z-10 bg-background/80 rounded-full p-1" title="View-only — download restricted">
                      <Lock className="w-3 h-3 text-muted-foreground" />
                    </div>
                  )}
                  {asset.file_type.startsWith('image') ? (
                    <SignedImage src={asset.file_url} alt={asset.original_name || ''} className="w-full h-full object-cover" />
                  ) : asset.file_type.startsWith('video') ? (
                    <div className="relative w-full h-full">
                      <SignedVideo
                        src={asset.file_url}
                        className="w-full h-full object-cover"
                        preload="metadata"
                        muted
                        playsInline
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/20 pointer-events-none">
                        <Play className="w-8 h-8 text-white drop-shadow" fill="currentColor" />
                      </div>
                    </div>
                  ) : asset.file_type === 'application/pdf' || (asset.original_name || '').toLowerCase().endsWith('.pdf') ? (
                    <AssetPdfTile src={asset.file_url} />
                  ) : (
                    <FileText className="w-10 h-10 text-muted-foreground" />
                  )}
                  {!asset.is_viewable && (
                    <Badge variant="destructive" className="absolute top-2 right-2 text-[9px]">
                      <EyeOff className="w-2.5 h-2.5 mr-0.5" /> Hidden
                    </Badge>
                  )}
                  {/* Pin-as-thumbnail star (top-right). Only for real, project-linked image assets. */}
                  {isDeletable(asset.id) && asset.patient_id && asset.file_type.startsWith('image') && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); toggleThumbnail(asset); }}
                      className={`absolute top-2 right-2 rounded-full p-1 transition-colors ${asset.is_thumbnail ? 'bg-warning/10 text-white' : 'bg-background/80 text-muted-foreground hover:text-warning'}`}
                      title={asset.is_thumbnail ? 'Pinned as project thumbnail — click to unpin' : 'Pin as project thumbnail'}
                    >
                      <Star className="w-3.5 h-3.5" fill={asset.is_thumbnail ? 'currentColor' : 'none'} />
                    </button>
                  )}
                </div>
                <CardContent className="p-3 space-y-1">
                  <p className="text-xs font-medium truncate">{asset.original_name || asset.category}</p>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-muted-foreground">{asset.patient_name} (Project)</span>
                    <Badge variant="outline" className="text-[9px]">{asset.category}</Badge>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Badge className={`text-[9px] ${sourceBadgeColor(asset.source)}`}>{asset.source}</Badge>
                    {asset.source_detail && <Badge variant="outline" className="text-[9px]">{asset.source_detail}</Badge>}
                  </div>
                  {/* Tags */}
                  {isDeletable(asset.id) && (
                    <div className="flex flex-wrap gap-0.5 items-center" onClick={e => e.stopPropagation()}>
                      {filterTagsForUser(asset.tags).map(t => (
                        <Badge key={t} variant="secondary" className="text-[8px] h-4 px-1">{t}</Badge>
                      ))}
                      {editingTagId === asset.id ? (
                        <Input
                          value={tagInput}
                          onChange={e => setTagInput(e.target.value)}
                          onKeyDown={async e => {
                            if (e.key === 'Enter' && tagInput.trim()) {
                              const newTags = [...new Set([...(asset.tags || []), ...tagInput.split(',').map(t => t.trim()).filter(Boolean)])];
                              await supabase.from('assets').update({ tags: newTags } as any).eq('id', asset.id);
                              setAssets(prev => prev.map(a => a.id === asset.id ? { ...a, tags: newTags } : a));
                              setEditingTagId(null); setTagInput('');
                            }
                            if (e.key === 'Escape') { setEditingTagId(null); setTagInput(''); }
                          }}
                          onBlur={() => { setEditingTagId(null); setTagInput(''); }}
                          className="h-4 w-20 text-[9px] px-1" placeholder="tag, tag" autoFocus
                        />
                      ) : (
                        <button className="text-[9px] text-muted-foreground hover:text-foreground px-1" onClick={() => { setEditingTagId(asset.id); setTagInput(''); }}>+ tag</button>
                      )}
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] text-muted-foreground">{formatDate(asset.created_at)}</p>
                    <div className="flex items-center gap-1">
                      {asset.patient_id && (
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-primary" title="Share to companion" onClick={(e) => { e.stopPropagation(); shareToCompanion(asset); }}>
                          <Share2 className="w-3 h-3" />
                        </Button>
                      )}
                      {isAdmin && isDeletable(asset.id) && (
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={(e) => { e.stopPropagation(); setDeleteTarget(asset); }}>
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {visible.map(asset => (
              <Card key={asset.id} className={`hover:shadow-md transition-shadow ${selectedIds.has(asset.id) ? 'ring-2 ring-primary' : ''}`}>
                <CardContent className="p-3 flex items-center gap-3">
                  {isAdmin && isDeletable(asset.id) && (
                    <Checkbox
                      checked={selectedIds.has(asset.id)}
                      onCheckedChange={() => toggleSelect(asset.id)}
                      className="shrink-0"
                    />
                  )}
                  <div className="w-10 h-10 bg-muted/30 rounded flex items-center justify-center shrink-0 cursor-pointer"
                    onClick={() => openPreview(asset)}>
                    {asset.file_type.startsWith('image') ? (
                      <SignedImage src={asset.file_url} alt="" className="w-full h-full object-cover rounded" />
                    ) : asset.file_type.startsWith('video') ? (
                      <Film className="w-4 h-4 text-muted-foreground" />
                    ) : (
                      <FileText className="w-4 h-4 text-muted-foreground" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium truncate">{asset.original_name || asset.category}</p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] text-muted-foreground">{asset.patient_name}</span>
                      <Badge className={`text-[9px] ${sourceBadgeColor(asset.source)}`}>{asset.source}</Badge>
                      {asset.source_detail && <Badge variant="outline" className="text-[9px]">{asset.source_detail}</Badge>}
                      {filterTagsForUser(asset.tags).map(t => <Badge key={t} variant="secondary" className="text-[8px] h-4 px-1">{t}</Badge>)}
                      <span className="text-[10px] text-muted-foreground">{formatDate(asset.created_at)}</span>
                      {asset.is_thumbnail && <Badge className="text-[8px] h-4 px-1 bg-warning text-white">★ Thumbnail</Badge>}
                    </div>
                  </div>
                  <Badge variant="outline" className="text-[9px] shrink-0">{asset.category}</Badge>
                  {isDeletable(asset.id) && asset.patient_id && asset.file_type.startsWith('image') && (
                    <Button variant="ghost" size="icon" className={`h-6 w-6 shrink-0 ${asset.is_thumbnail ? 'text-warning' : 'text-muted-foreground hover:text-warning'}`} title={asset.is_thumbnail ? 'Unpin thumbnail' : 'Pin as project thumbnail'} onClick={(e) => { e.stopPropagation(); toggleThumbnail(asset); }}>
                      <Star className="w-3 h-3" fill={asset.is_thumbnail ? 'currentColor' : 'none'} />
                    </Button>
                  )}
                  {asset.patient_id && (
                    <Button variant="ghost" size="icon" className="h-6 w-6 text-primary shrink-0" title="Share to companion" onClick={(e) => { e.stopPropagation(); shareToCompanion(asset); }}>
                      <Share2 className="w-3 h-3" />
                    </Button>
                  )}
                  {isAdmin && isDeletable(asset.id) && (
                    <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive shrink-0" onClick={(e) => { e.stopPropagation(); setDeleteTarget(asset); }}>
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
        {!loading && filtered.length > visible.length && (
          <div className="flex justify-center mt-4">
            <Button variant="outline" size="sm" onClick={() => setRenderLimit(n => n + 60)}>
              Load more ({filtered.length - visible.length} remaining)
            </Button>
          </div>
        )}
      </main>

      <FilePreviewModal
        file={previewFile}
        isOpen={!!previewFile}
        onClose={() => setPreviewFile(null)}
        allowDownload={previewAccess.allowDownload}
        forceWatermarkDownload={previewAccess.mustWatermark}
      />

      {/* Single delete dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Permanently Delete File?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove "{deleteTarget?.original_name || deleteTarget?.category}" from storage. 
              Any linked reports or plans will show a "content removed" placeholder instead. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={permanentDeleteAsset} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete Permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk delete dialog */}
      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selectedIds.size} Files Permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove {selectedIds.size} file{selectedIds.size !== 1 ? 's' : ''} from storage.
              Any linked reports, plans, or journey links will show a "content removed" placeholder. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={bulkDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete {selectedIds.size} Files
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk tag dialog */}
      <AlertDialog open={bulkTagOpen} onOpenChange={setBulkTagOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Add Tag to {selectedIds.size} Files</AlertDialogTitle>
            <AlertDialogDescription>
              Enter one or more tags (comma-separated) to add to the selected assets.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={bulkTagInput} onChange={e => setBulkTagInput(e.target.value)} placeholder="tag1, tag2" className="mt-2" />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!bulkTagInput.trim()} onClick={async () => {
              const newTags = bulkTagInput.split(',').map(t => t.trim()).filter(Boolean);
              if (newTags.length === 0) return;
              const toUpdate = [...selectedIds].filter(isDeletable);
              for (const id of toUpdate) {
                const asset = assets.find(a => a.id === id);
                if (asset) {
                  const merged = [...new Set([...(asset.tags || []), ...newTags])];
                  await supabase.from('assets').update({ tags: merged } as any).eq('id', id);
                }
              }
              setAssets(prev => prev.map(a => toUpdate.includes(a.id) ? { ...a, tags: [...new Set([...(a.tags || []), ...newTags])] } : a));
              setBulkTagOpen(false);
              setBulkTagInput('');
              toast.success(`Tags added to ${toUpdate.length} assets`);
            }}>
              Add Tags
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk permission switch confirmation */}
      <AlertDialog open={!!bulkFlag} onOpenChange={(o) => !o && setBulkFlag(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Mark all {bulkFlag === 'downloadable' ? 'downloadable' : 'viewable'}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This is a permission switch, not a download. It will let anyone who can see this
              project {bulkFlag === 'downloadable' ? 'download' : 'view'} the{' '}
              {filtered.filter(a => isDeletable(a.id)).length} file(s) currently shown by your filters.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={async () => { const f = bulkFlag; setBulkFlag(null); if (f) await applyBulkFlag(f); }}>
              Apply
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk download with filename prefix */}
      <AlertDialog open={bulkDownloadOpen} onOpenChange={(o) => !o && !downloading && setBulkDownloadOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Download {downloadCandidates.length} file(s) as ZIP</AlertDialogTitle>
            <AlertDialogDescription>
              Optionally add a prefix — every file inside the ZIP is renamed to
              "prefix_originalname". Files you are not allowed to download are skipped.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            value={downloadPrefix}
            onChange={(e) => setDownloadPrefix(e.target.value)}
            placeholder="e.g. RheaNair-Pre"
            className="mt-2"
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={downloading}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={downloading}
              onClick={(e) => { e.preventDefault(); runBulkDownload(); }}
            >
              {downloading ? 'Preparing…' : 'Download ZIP'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
