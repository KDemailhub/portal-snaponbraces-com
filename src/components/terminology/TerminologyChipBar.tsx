/**
 * TerminologyChipBar — drop-in widget that renders existing chips and an
 * autosuggest input together. Designed to sit ABOVE any existing textarea
 * without altering the textarea itself; the free text remains untouched.
 *
 * Caller owns the `value` array (PresetTag[]) and the persistence; the
 * widget is purely UI + change events.
 *
 * Flag-aware: renders nothing when `terminology_engine` is off, so existing
 * editors look exactly as before until the flag is flipped.
 */
import { useCallback } from 'react';
import { useFeatureFlag } from '@/lib/feature-flags';
import TermAutosuggest from './TermAutosuggest';
import TermChipStrip from './TermChipStrip';
import type { TerminologyScope, PresetTag, TerminologyTerm } from '@/lib/terminology';

interface Props {
  scope: TerminologyScope;
  section?: string | null;
  value: PresetTag[];
  onChange: (next: PresetTag[]) => void;
  /** Optional: when a term has a remarks_template, append it to a long-form
   *  field via this callback. Caller decides whether to insert into the
   *  textarea or ignore — we never overwrite. */
  onTemplate?: (template: string, term: TerminologyTerm) => void;
  placeholder?: string;
  readOnly?: boolean;
  className?: string;
  /** Hide the input but keep the chip strip (read-only contexts). */
  hideInput?: boolean;
}

export default function TerminologyChipBar({
  scope, section, value, onChange, onTemplate, placeholder, readOnly, className, hideInput,
}: Props) {
  const enabled = useFeatureFlag('terminology_engine');
  const tags = Array.isArray(value) ? value : [];

  const accept = useCallback((tag: PresetTag, term: TerminologyTerm) => {
    if (tags.some((t) => t.preset_id === tag.preset_id && (t.section ?? null) === (tag.section ?? null))) return;
    onChange([...tags, tag]);
    if (onTemplate && term.remarks_template) onTemplate(term.remarks_template, term);
  }, [tags, onChange, onTemplate]);

  const remove = useCallback((_t: PresetTag, idx: number) => {
    const next = tags.slice(); next.splice(idx, 1); onChange(next);
  }, [tags, onChange]);

  if (!enabled && tags.length === 0) return null;

  return (
    <div className={`flex flex-col gap-1.5 ${className ?? ''}`}>
      <TermChipStrip tags={tags} onRemove={readOnly ? undefined : remove} readOnly={readOnly} />
      {enabled && !readOnly && !hideInput && (
        <TermAutosuggest
          scope={scope}
          section={section}
          placeholder={placeholder}
          onAccept={accept}
        />
      )}
    </div>
  );
}