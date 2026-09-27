/**
 * useFxProposal — proposes today's rate (1 USD = N local) for a currency:
 * the live market rate when reachable, else the workspace default. The rate
 * is then frozen on the saved record together with where it came from.
 */
import { useCallback, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { getLiveFxRates } from '@/lib/fx-rates.functions';
import { getCurrencySettings, getDefaultFx, resolveFxAtSave, round6 } from '@/lib/money';

export function useFxProposal(initialRate = 1) {
  const fetchLive = useServerFn(getLiveFxRates);
  const [rate, setRate] = useState<number>(initialRate);
  const [source, setSource] = useState<string>('');

  const propose = useCallback(async (cur: string) => {
    if (cur === 'USD') { setRate(1); setSource(''); return; }
    try {
      const live = await fetchLive();
      const r = live?.rates?.[cur];
      if (r && r > 0) { setRate(round6(r)); setSource(`live market rate ${live!.rate_date} (${live!.source})`); return; }
    } catch { /* fall through */ }
    const s = await getCurrencySettings();
    setRate(round6(getDefaultFx(cur, s)));
    setSource(`workspace default rate${s.default_fx_updated_at ? ` (updated ${s.default_fx_updated_at.slice(0, 10)})` : ''}`);
  }, [fetchLive]);

  const resolveForSave = useCallback(async (cur: string) => {
    const resolved = await resolveFxAtSave(cur, rate, source, fetchLive);
    setRate(resolved.rate);
    setSource(resolved.source);
    return resolved;
  }, [fetchLive, rate, source]);

  return { rate, setRate, source, setSource, propose, resolveForSave };
}
