/**
 * Live exchange rates (1 USD = N local) from a free public market-rate feed.
 * Cached in memory for 6 hours. Used only to PROPOSE a rate; the rate that
 * counts is the one frozen on the invoice when it is saved.
 */
import { createServerFn } from '@tanstack/react-start';

type Payload = { rates: Record<string, number>; fetched_at: string; rate_date: string; source: string };
let cache: { at: number; data: Payload } | null = null;
const TTL = 6 * 60 * 60 * 1000;

export const getLiveFxRates = createServerFn({ method: 'GET' }).handler(async (): Promise<Payload | null> => {
  if (cache && Date.now() - cache.at < TTL) return cache.data;
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { headers: { accept: 'application/json' } });
    if (!res.ok) return cache?.data ?? null;
    const j: any = await res.json();
    if (j?.result !== 'success' || !j?.rates) return cache?.data ?? null;
    const rates: Record<string, number> = {};
    for (const [k, v] of Object.entries(j.rates)) if (typeof v === 'number' && v > 0) rates[k] = v;
    const data: Payload = {
      rates,
      fetched_at: new Date().toISOString(),
      rate_date: j.time_last_update_utc ? new Date(j.time_last_update_utc).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
      source: 'open.er-api.com',
    };
    cache = { at: Date.now(), data };
    return data;
  } catch {
    return cache?.data ?? null;
  }
});
