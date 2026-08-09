/**
 * useClinicalColorMap — single React Query hook that loads service / procedure
 * presets and exposes a stable colour map for the Clinical Tooth Chart and
 * its popovers. Cached for 5 minutes; one query no matter how many panels
 * subscribe.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { buildPresetColorMap, makeColorMap, type ClinicalColorMap } from '@/lib/clinical-color-map';
import { usePresetsLive } from './usePresetsLive';

export function useClinicalColorMap(): {
  map: ClinicalColorMap;
  presets: Array<{ id: string; name: string; code: string | null; type: string | null; category: string | null; fee_usd: number | null; unit_price: number | null; mappings: any; specialty_group?: string | null }>;
  isLoading: boolean;
} {
  const qc = useQueryClient();
  const tick = usePresetsLive('presets');
  useEffect(() => {
    if (tick > 0) qc.invalidateQueries({ queryKey: ['clinical', 'presets', 'service-and-procedure'] });
  }, [tick, qc]);
  const { data, isLoading } = useQuery({
    queryKey: ['clinical', 'presets', 'service-and-procedure'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('presets')
        .select('id, name, code, type, category, fee_usd, unit_price, mappings, specialty_group')
        .or('type.in.(service,procedure,fee,item,icd10),category.in.(fee,item,request_type,procedure,icd10)')
        .eq('active', true)
        .eq('is_deleted', false)
        .order('name');
      if (error) throw error;
      return data || [];
    },
  });

  const presets = data || [];
  const map = useMemo(() => makeColorMap(buildPresetColorMap(presets)), [presets]);

  return { map, presets, isLoading };
}