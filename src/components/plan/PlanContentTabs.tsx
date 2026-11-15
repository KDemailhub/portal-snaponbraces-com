import { useMemo, useState } from 'react';
import { formatDateTime } from '@/lib/utils';
import { normalizeFields, BuilderElementType } from '@/lib/form-builder';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import FeasibilityCard from '@/components/FeasibilityCard';
import FilePreviewModal, { PreviewFile } from '@/components/FilePreviewModal';
import HtmlDocFrame from '@/components/HtmlDocFrame';
import IPRQuadrantDiagram from '@/components/clinical/IPRQuadrantDiagram';
import PalmerToothPicker from '@/components/clinical/PalmerToothPicker';
import PdfEmbed from '@/components/PdfEmbed';
import RichTextView from '@/components/RichTextView';
import TableSectionView from '@/components/TableSectionView';
import ToothMovementChart from '@/components/ToothMovementChart';
import WatermarkedImage from '@/components/WatermarkedImage';
import { SignedImage, SignedLink } from '@/components/SignedImage';
import { SignedAudio, SignedVideo } from '@/components/SignedVideo';
import { IPRData, ToothMovementData } from '@/lib/csv-parser';
import { sanitizeSvg } from '@/lib/sanitize';
import { resolveMediaUrl } from '@/lib/media-utils';
import { useFocusTarget } from '@/hooks/useFocusTarget';
import PlanEmbedFrame, { type MaskCorner } from '@/components/plan/PlanEmbedFrame';
import GuestRemarkForm, { type GuestRemarkConfig } from '@/components/plan/GuestRemarkForm';
import { Trash2, User } from 'lucide-react';

export interface PlanContentSection {
  id?: string;
  plan_id?: string;
  section_type: string;
  data_json: any;
  file_url: string | null;
  caption: string | null;
  sort_order: number;
}

export interface PlanContentRemark {
  id?: string;
  plan_id?: string;
  remark_text: string;
  created_at: string;
  display_name?: string;
  /** Guest remarks come from share-link holders — unverified identity. */
  is_guest?: boolean;
  guest_name?: string | null;
  guest_location?: string | null;
  guest_ip?: string | null;
  guest_phone?: string | null;
  guest_email?: string | null;
}

interface Props {
  planId: string;
  sections: PlanContentSection[];
  remarks?: PlanContentRemark[];
  includeRemarks?: boolean;
  allowDownload?: boolean;
  mediaMode?: 'public' | 'signed';
  className?: string;
  /** Raw `presets.fields` from the plan's source preset. When supplied, the
   *  current preset section title is used for tab labels so Catalogue renames
   *  update existing app/shared views without re-saving every plan. */
  presetFields?: unknown;
  /** Real plan id — needed to open hidden embedded viewers in signed-in views. */
  planUuid?: string;
  /** When supplied, share-link holders can post a guest remark. */
  guestRemark?: GuestRemarkConfig | null;
  /** Staff-only: show guest contact details and allow deleting guest remarks. */
  showGuestDetails?: boolean;
  onDeleteRemark?: (remarkId: string) => void;
  /** Called after a guest remark is posted so the caller can refetch. */
  onGuestRemarkPosted?: () => void;
}

const TYPE_LABELS: Record<string, string> = {
  feasibility: 'Feasibility',
  ipr: 'IPR',
  movement: 'Movement',
  image: 'Images',
  video: 'Video',
  audio: 'Audio',
  tooth_chart: 'Tooth Chart',
  model_analysis: 'Model Analysis',
  cephalometric: 'Cephalometric',
  table: 'Tables',
  form: 'Form',
  embed: 'Viewer',
};

function splitBuilderCaption(caption: string | null | undefined) {
  const raw = (caption || '').trim();
  const delimiter = raw.includes(' — ') ? ' — ' : raw.includes(' – ') ? ' – ' : '';
  if (!delimiter) return { sectionTitle: '', elementLabel: raw };
  const [sectionTitle, ...rest] = raw.split(delimiter);
  return { sectionTitle: sectionTitle.trim(), elementLabel: rest.join(' — ').trim() };
}

function norm(v: unknown): string {
  return String(v || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function builderSectionTitle(section: PlanContentSection): string {
  const fromBuilder = section.data_json?._builder?.section_title;
  if (typeof fromBuilder === 'string' && fromBuilder.trim()) return fromBuilder.trim();
  const fromRoot = section.data_json?.section_title || section.data_json?.builder_section_title;
  if (typeof fromRoot === 'string' && fromRoot.trim()) return fromRoot.trim();
  const fromElement = section.data_json?.element?.section_title;
  if (typeof fromElement === 'string' && fromElement.trim()) return fromElement.trim();
  return splitBuilderCaption(section.caption).sectionTitle;
}
/** element.type -> plan section_type mapping (kept in sync with PlanEditor.applyPresetSections). */
const ELEMENT_TO_SECTION_TYPE: Record<string, string[]> = {
  ipr_data: ['ipr'], ipr_only: ['ipr'], ipr_combined: ['ipr', 'movement'],
  tooth_movement: ['movement'], movement_only: ['movement'],
  feasibility: ['feasibility'],
  image: ['image'], images: ['image'], gallery: ['image'],
  video: ['video'], audio: ['audio'],
  model_analysis: ['model_analysis'], cephalometric: ['cephalometric'],
  tooth_chart: ['tooth_chart'],
  table: ['table'], key_value_table: ['table'],
  embed_url: ['embed'],
  single_line: ['form'], text: ['form'], multi_line: ['form'], textarea: ['form'],
  wysiwyg: ['form'], number: ['form'], date: ['form'], yes_no: ['form'],
  radio: ['form'], checkbox: ['form'], dropdown: ['form'], notes: ['form'],
  file: ['form'], pdf_doc: ['form'], html_doc: ['form'], signature: ['form'],
};

/** Build, from a preset's fields, ordered and stable-id maps for resolving
 *  section navigation titles. Section titles are the tab labels; element
 *  labels remain content captions only. */
function buildPresetOverlay(presetFields: unknown) {
  const byType: Record<string, string[]> = {};
  const bySectionId: Record<string, string> = {};
  const byElementId: Record<string, string> = {};
  const orderedTitles: string[] = [];
  const hasPreset = presetFields != null;
  if (!hasPreset) return { byType, bySectionId, byElementId, orderedTitles, hasPreset };
  try {
    const sections = normalizeFields(presetFields);
    for (const s of sections) {
      if (s.id) bySectionId[s.id] = s.title;
      if (s.title && !orderedTitles.includes(s.title)) orderedTitles.push(s.title);
      for (const el of s.elements) {
        const types = ELEMENT_TO_SECTION_TYPE[el.type as BuilderElementType] || [];
        for (const t of types) {
          (byType[t] ||= []).push(s.title);
        }
        if (el.id) byElementId[el.id] = s.title;
      }
    }
  } catch { /* ignore malformed presets */ }
  return { byType, bySectionId, byElementId, orderedTitles, hasPreset };
}

function sectionContentLabel(section: PlanContentSection): string {
  const parts = splitBuilderCaption(section.caption);
  return parts.elementLabel || parts.sectionTitle || TYPE_LABELS[section.section_type] || section.section_type;
}

/** Top-level tab (section) per content type; item captions stay sub-section titles. */
const TAB_LABELS: Record<string, string> = {
  feasibility: 'Feasibility', ipr: 'IPR Data', movement: 'Tooth Movement',
  image: 'Images', model_analysis: 'Analysis', cephalometric: 'Analysis',
  video: 'Simulation', table: 'Table',
};
const TAB_ORDER = ['Feasibility', 'IPR Data', 'Tooth Movement', 'Images', 'Analysis', 'Simulation', 'Table'];

function tabFallback(sectionType: string): string {
  return TAB_LABELS[sectionType] || TYPE_LABELS[sectionType] || sectionType.replace(/_/g, ' ');
}

function readonlyValue(value: any) {
  if (Array.isArray(value)) return value.join(', ');
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  if (value == null || value === '') return '—';
  return String(value);
}

export default function PlanContentTabs({
  planId,
  sections,
  remarks = [],
  includeRemarks = true,
  allowDownload = true,
  mediaMode = 'public',
  className,
  presetFields,
  planUuid,
  guestRemark = null,
  showGuestDetails = false,
  onDeleteRemark,
  onGuestRemarkPosted,
}: Props) {
  useFocusTarget('remark');
  const [activeByPlan, setActiveByPlan] = useState<Record<string, string>>({});
  const [previewFile, setPreviewFile] = useState<PreviewFile | null>(null);

  const overlay = useMemo(() => buildPresetOverlay(presetFields), [presetFields]);

  const resolveSection = (section: PlanContentSection): { id: string; label: string } => {
    const sectionId: string | undefined =
      section.data_json?._builder?.section_id || section.data_json?.element?.section_id;
    const elId: string | undefined =
      section.data_json?._builder?.element_id || section.data_json?.element?.id;
    // Priority (labels ALWAYS follow the preset section title — never element captions):
    // 1. Stable preset section id.
    if (sectionId && overlay.bySectionId[sectionId]) {
      const label = overlay.bySectionId[sectionId];
      return { id: `lbl:${norm(label)}`, label };
    }
    // 2. Element id → preset section (legacy rows without section_id).
    if (elId && overlay.byElementId[elId]) {
      const label = overlay.byElementId[elId];
      return { id: `lbl:${norm(label)}`, label };
    }
    // 3. Element-type → first matching preset section.
    const byTypeLabel = overlay.byType[section.section_type]?.[0];
    if (byTypeLabel) return { id: `lbl:${norm(byTypeLabel)}`, label: byTypeLabel };
    // 4. Preset resolved but this row doesn't map — stored builder section title,
    //    but only if it matches a real preset section (avoids element-label leakage).
    if (overlay.hasPreset) {
      const stored = builderSectionTitle(section);
      if (stored && overlay.orderedTitles.some((t) => norm(t) === norm(stored))) {
        return { id: `lbl:${norm(stored)}`, label: stored };
      }
      return { id: `type:${section.section_type}`, label: tabFallback(section.section_type) };
    }
    // 5. No preset overlay at all → type-based tab.
    return { id: `type:${section.section_type}`, label: tabFallback(section.section_type) };
  };

  const groups = useMemo(() => {
    const ordered = [...sections].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const map = new Map<string, { key: string; label: string; sections: PlanContentSection[] }>();
    // Safety net: also dedupe by normalized label so two groups that resolved
    // via different keys (id vs. label) but share the same visible title end
    // up in a single tab.
    const keyByLabel = new Map<string, string>();
    for (const section of ordered) {
      const { id, label } = resolveSection(section);
      const labelKey = `lbl:${norm(label)}`;
      const canonical = keyByLabel.get(labelKey) || id;
      keyByLabel.set(labelKey, canonical);
      const existing = map.get(canonical);
      if (existing) existing.sections.push(section);
      else map.set(canonical, { key: canonical, label, sections: [section] });
    }

    const list = Array.from(map.values()).filter((group) => group.sections.length > 0);
    // Sort by preset section order when we have an overlay. Groups whose labels
    // don't appear in the preset go after preset-ordered groups, preserving
    // their first-encounter order.
    {
      const titles = overlay.hasPreset && overlay.orderedTitles.length > 0 ? overlay.orderedTitles : [];
      const orderIdx = (label: string) => {
        const i = titles.findIndex((t) => norm(t) === norm(label));
        if (i !== -1) return i;
        const c = TAB_ORDER.findIndex((t) => norm(t) === norm(label));
        return titles.length + (c === -1 ? TAB_ORDER.length : c);
      };
      list.sort((a, b) => orderIdx(a.label) - orderIdx(b.label));
    }
    if (includeRemarks && (remarks.length > 0 || guestRemark?.enabled)) {
      list.push({ key: 'remarks', label: 'Remarks', sections: [] });
    }
    return list;
  }, [sections, remarks.length, includeRemarks, overlay, guestRemark?.enabled]);

  const activeKey = activeByPlan[planId] || groups[0]?.key || '';
  const activeGroup = groups.find((g) => g.key === activeKey) || groups[0];

  if (!activeGroup) return <p className="text-sm text-muted-foreground py-2">No content</p>;

  const MediaMissing = () => (
    <div className="flex items-center gap-2 p-4 bg-muted/30 rounded-lg text-sm text-muted-foreground">
      <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
      <span>This content may have been modified or removed. Please contact the administrator if needed.</span>
    </div>
  );

  const renderImage = (section: PlanContentSection, idx: number) => {
    const label = sectionContentLabel(section) || `Image ${idx + 1}`;
    const mediaUrl = resolveMediaUrl(section);
    if (!mediaUrl) return MediaMissing();
    return (
      <div
        className="w-full rounded-lg overflow-hidden cursor-pointer hover:opacity-90 transition-opacity"
        onClick={() => setPreviewFile({ name: label, url: mediaUrl, type: 'image/jpeg', size: 0 })}
      >
        {mediaMode === 'signed' ? (
          <SignedImage src={mediaUrl} alt={label} className="w-full rounded-lg object-cover" />
        ) : (
          <WatermarkedImage src={mediaUrl} alt={label} allowDownload={allowDownload} className="w-full" />
        )}
      </div>
    );
  };

  const renderFormField = (section: PlanContentSection, idx: number) => {
    const element = section.data_json?.element || {};
    const label = element.label || sectionContentLabel(section) || 'Field';
    const value = section.data_json?.value;
    const attachment = value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    const signedSectionUrl = section.file_url && /^https?:\/\//i.test(section.file_url) && /[?&]token=/.test(section.file_url)
      ? section.file_url
      : null;
    const attachmentUrl = signedSectionUrl || attachment?.file_url || attachment?.url || attachment?.storage_path || section.file_url;
    return (
      <div key={section.id || idx} className="rounded-md border border-border/50 p-3 space-y-1">
        <div className="text-xs font-medium flex items-center gap-1">
          {label}
          {element.required && <span className="text-destructive">*</span>}
        </div>
        {element.description && <p className="text-[10px] text-muted-foreground">{element.description}</p>}
        {element.type === 'pdf_doc' ? (
          attachmentUrl ? <PdfEmbed src={attachmentUrl} title={attachment?.name || label || 'PDF document'} height={520} allowDownload={allowDownload} /> : <p className="text-sm text-muted-foreground">No PDF uploaded yet</p>
        ) : element.type === 'image' || element.type === 'gallery' ? (
          attachmentUrl ? (
            mediaMode === 'signed'
              ? <SignedImage src={attachmentUrl} alt={attachment?.name || label || 'Image'} className="w-full max-h-[32rem] object-contain rounded-md" />
              : <WatermarkedImage src={attachmentUrl} alt={attachment?.name || label || 'Image'} allowDownload={allowDownload} className="w-full" />
          ) : <p className="text-sm text-muted-foreground">No image uploaded yet</p>
        ) : element.type === 'video' ? (
          attachmentUrl ? (
            mediaMode === 'signed'
              ? <SignedVideo src={attachmentUrl} controls controlsList="nodownload" playsInline className="w-full rounded-lg" />
              : <video src={attachmentUrl} controls controlsList="nodownload" playsInline className="w-full rounded-lg">Your browser does not support video playback.</video>
          ) : <p className="text-sm text-muted-foreground">No video uploaded yet</p>
        ) : element.type === 'audio' ? (
          attachmentUrl ? (
            mediaMode === 'signed'
              ? <SignedAudio src={attachmentUrl} controlsList="nodownload" />
              : <audio src={attachmentUrl} controls controlsList="nodownload" className="w-full">Your browser does not support audio playback.</audio>
          ) : <p className="text-sm text-muted-foreground">No audio uploaded yet</p>
        ) : element.type === 'file' || element.type === 'html_doc' ? (
          attachmentUrl ? <Button asChild variant="outline" size="sm" className="h-7 text-xs"><SignedLink href={attachmentUrl}>Open {attachment?.name || label || 'file'}</SignedLink></Button> : <p className="text-sm text-muted-foreground">No file uploaded yet</p>
        ) : element.type === 'wysiwyg' ? (
          value ? <RichTextView html={value} className="text-sm" /> : <p className="text-sm text-muted-foreground">—</p>
        ) : (
          <p className="text-sm whitespace-pre-wrap">{readonlyValue(value)}</p>
        )}
      </div>
    );
  };

  const renderSection = (section: PlanContentSection, idx: number) => {
    const label = sectionContentLabel(section);
    switch (section.section_type) {
      case 'feasibility':
        return <FeasibilityCard key={section.id || idx} data={section.data_json} caption={label} />;
      case 'ipr':
        return (
          <div key={section.id || idx} className="space-y-2">
            {label && <p className="text-sm font-medium">{label}</p>}
            <IPRQuadrantDiagram iprData={section.data_json as IPRData} extractions={(section.data_json as any)?.extractions} toothAnnotations={(section.data_json as any)?.toothAnnotations} />
          </div>
        );
      case 'movement':
        return (
          <div key={section.id || idx} className="space-y-2">
            {label && <p className="text-sm font-medium">{label}</p>}
            <ToothMovementChart data={section.data_json as ToothMovementData} />
          </div>
        );
      case 'image':
        return (
          <div key={section.id || idx} className="space-y-1">
            {renderImage(section, idx)}
            {label && <p className="text-xs text-muted-foreground">{label}</p>}
          </div>
        );
      case 'video': {
        const videoUrl = resolveMediaUrl(section);
        return (
          <div key={section.id || idx} className="space-y-2">
            {label && <p className="text-sm text-muted-foreground">{label}</p>}
            {videoUrl ? (
              mediaMode === 'signed'
                ? <SignedVideo src={videoUrl} controls controlsList="nodownload" playsInline className="w-full rounded-lg" />
                : <video src={videoUrl} controls controlsList="nodownload" playsInline className="w-full rounded-lg">Your browser does not support video playback.</video>
            ) : MediaMissing()}
          </div>
        );
      }
      case 'audio': {
        const audioUrl = resolveMediaUrl(section);
        return (
          <div key={section.id || idx} className="space-y-2">
            {audioUrl ? (
              mediaMode === 'signed'
                ? <SignedAudio src={audioUrl} controlsList="nodownload" />
                : <audio src={audioUrl} controls controlsList="nodownload" className="w-full">Your browser does not support audio playback.</audio>
            ) : MediaMissing()}
            {section.data_json?.transcription && <div className="p-3 bg-muted/50 rounded-lg text-sm whitespace-pre-wrap">{section.data_json.transcription}</div>}
          </div>
        );
      }
      case 'tooth_chart': {
        const teeth: string[] = section.data_json?.teeth || [];
        return (
          <div key={section.id || idx} className="space-y-2">
            {label && <p className="text-sm font-medium">{label}</p>}
            <PalmerToothPicker selected={new Set(teeth)} onChange={() => {}} readOnly />
            {section.data_json?.notes && <RichTextView html={section.data_json.notes} className="text-sm" />}
          </div>
        );
      }
      case 'model_analysis': {
        const modelUrl = resolveMediaUrl(section);
        const isPdf = !!modelUrl && (section.data_json?.embedded_pdf || /\.pdf(\?|$)/i.test(modelUrl));
        return (
          <div key={section.id || idx} className="space-y-2">
            {label && <p className="text-sm font-medium">{label}</p>}
            {isPdf ? <PdfEmbed src={modelUrl} title={label || 'Model Analysis'} height={560} allowDownload={allowDownload} /> : null}
            {!isPdf && section.data_json?.discrepancies && (
              <div className="overflow-x-auto rounded-lg border border-border/50">
                <table className="min-w-full text-xs border-collapse">
                  <thead><tr className="bg-muted/40"><th className="text-left p-1.5">Description</th><th className="text-center p-1.5">Norm</th><th className="text-center p-1.5">Value</th><th className="text-center p-1.5">Diff</th></tr></thead>
                  <tbody>{section.data_json.discrepancies.map((d: any, i: number) => <tr key={i} className="border-t border-border/30"><td className="p-1.5">{d.description}</td><td className="p-1.5 text-center text-muted-foreground">{d.norm || '—'}</td><td className="p-1.5 text-center font-medium">{d.value || '—'}</td><td className="p-1.5 text-center">{d.diff || '—'}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </div>
        );
      }
      case 'cephalometric': {
        const cephUrl = resolveMediaUrl(section);
        return (
          <div key={section.id || idx} className="space-y-3">
            {label && <p className="text-sm font-medium">{label}</p>}
            {section.data_json?.cephSvg && !section.data_json?.htmlDoc && !cephUrl && <div className="flex justify-center border border-border/30 rounded-lg p-2 bg-card max-h-72 overflow-auto" dangerouslySetInnerHTML={{ __html: sanitizeSvg(section.data_json.cephSvg) }} />}
            {(section.data_json?.htmlDoc || cephUrl) && <HtmlDocFrame html={section.data_json?.htmlDoc} src={section.data_json?.htmlDoc ? undefined : cephUrl} downloadName={label ? `${label}.html` : 'cephalometric.html'} maxHeight={900} />}
            {!section.data_json?.htmlDoc && !section.data_json?.cephSvg && !cephUrl && <p className="text-sm text-muted-foreground italic">No cephalometric content uploaded.</p>}
          </div>
        );
      }
      case 'embed': {
        const embedSrc: string | null = section.data_json?.embed_src ?? null;
        return (
          <PlanEmbedFrame
            key={section.id || idx}
            embedSrc={embedSrc}
            planId={embedSrc ? null : (section.plan_id || planUuid || null)}
            sectionKey={section.data_json?.embed_key || null}
            label={label}
            aspect={section.data_json?.aspect}
            maskCorners={(section.data_json?.mask_corners as MaskCorner[]) || null}
          />
        );
      }
      case 'table':
        return <TableSectionView key={section.id || idx} data={section.data_json} caption={label} />;
      case 'form':
        return renderFormField(section, idx);
      default:
        return null;
    }
  };

  return (
    <div className={['space-y-3', className].filter(Boolean).join(' ')}>
      {groups.length > 1 && (
        <div className="flex items-center gap-1 overflow-x-auto pb-1 sticky top-0 bg-background z-10 pt-1">
          {groups.map((group) => (
            <Button
              key={group.key}
              type="button"
              size="sm"
              variant={activeGroup.key === group.key ? 'default' : 'ghost'}
              className="text-xs h-8 px-3 rounded-full whitespace-nowrap"
              onClick={() => setActiveByPlan((prev) => ({ ...prev, [planId]: group.key }))}
            >
              {group.label}
            </Button>
          ))}
        </div>
      )}

      {activeGroup.key === 'remarks' ? (
        <div className="space-y-3">
          {remarks.length === 0 && (
            <p className="text-xs text-muted-foreground">No remarks yet.</p>
          )}
          {remarks.map((remark, i) => (
            <div key={remark.id || i} data-focus-id={remark.id} className="flex gap-2 text-sm">
              <span className="text-xs text-muted-foreground shrink-0">{formatDateTime(remark.created_at)}</span>
              <div className="min-w-0 flex-1 space-y-0.5">
                {remark.is_guest && (
                  <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                    <User className="h-3 w-3" />
                    <span className="font-medium text-foreground">{remark.guest_name || 'Guest'}</span>
                    <span className="rounded bg-muted px-1">via link</span>
                    {remark.guest_location && <span>· {remark.guest_location}</span>}
                    {showGuestDetails && remark.guest_phone && <span>· {remark.guest_phone}</span>}
                    {showGuestDetails && remark.guest_email && <span>· {remark.guest_email}</span>}
                    {showGuestDetails && remark.guest_ip && <span>· IP {remark.guest_ip}</span>}
                  </div>
                )}
                <RichTextView html={remark.remark_text} className="text-sm" />
              </div>
              {showGuestDetails && remark.is_guest && remark.id && onDeleteRemark && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-destructive print:hidden"
                  title="Delete guest remark"
                  onClick={() => onDeleteRemark(remark.id!)}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              )}
            </div>
          ))}
          {guestRemark?.enabled && (
            <GuestRemarkForm config={guestRemark} onPosted={onGuestRemarkPosted} />
          )}
        </div>
      ) : (
        <div className={activeGroup.sections.some((s) => s.section_type === 'image') && activeGroup.sections.every((s) => s.section_type === 'image') ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-4'}>
          {activeGroup.sections.map(renderSection)}
        </div>
      )}

      <FilePreviewModal file={previewFile} isOpen={!!previewFile} onClose={() => setPreviewFile(null)} allowDownload={allowDownload} />
    </div>
  );
}