/**
 * useTerminology — React hook that exposes sections + terms for a given
 * scope, with live invalidation via usePresetsLive. Bundles a small search
 * helper for the autosuggest input.
 */
import { useEffect, useMemo, useState } from 'react';
import { listSections, listTerms, rankMatches, invalidateTerminologyCache,
  type PresetSection, type TerminologyTerm, type TerminologyScope } from '@/lib/terminology';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { useFeatureFlag } from '@/lib/feature-flags';

export function useTerminology(scope: TerminologyScope, section?: string | null) {
  const enabled = useFeatureFlag('terminology_engine');
  const tickPresets = usePresetsLive('presets', 'terminology');
  const [sections, setSections] = useState<PresetSection[]>([]);
  const [terms, setTerms] = useState<TerminologyTerm[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled) { setSections([]); setTerms([]); return; }
    let cancelled = false;
    setLoading(true);
    invalidateTerminologyCache();
    Promise.all([listSections(scope), listTerms(scope, section ?? undefined)])
      .then(([secs, ts]) => {
        if (cancelled) return;
        setSections(secs);
        setTerms(ts);
      })
      .catch(() => { /* silent — flag-gated */ })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [enabled, scope, section, tickPresets]);

  const search = useMemo(() => (q: string, limit = 8) => rankMatches(q, terms, limit), [terms]);

  return { enabled, loading, sections, terms, search };
}