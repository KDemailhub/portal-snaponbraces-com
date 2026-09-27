/**
 * Money / currency helpers — single source of truth.
 *
 * The application's BASE currency is USD. Every monetary record stores its
 * local-currency amount, the currency code, and a frozen FX rate captured at
 * save time. Roll-ups always use the `amount_base` snapshot so historical
 * totals never drift when rates change later.
 */
import { supabase } from '@/integrations/supabase/client';

export const BASE_CURRENCY = 'USD';

/**
 * safeNum — coerce any value to a finite number. Use this anywhere we are
 * about to call `.toFixed()`, do arithmetic, or compare against thresholds
 * on data that originated from the database (where columns can be NULL or
 * missing entirely on partially-filled rows).
 */
export function safeNum(value: unknown, fallback = 0): number {
  if (value == null || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * round2 — money rounding. Every monetary column in the database is
 * `numeric(14,2)`, so any amount we compute in JS and then persist (or
 * display as a total) must be rounded to 2 decimals first. This is what
 * keeps totals from drifting into `110.60000000000001`.
 */
export function round2(value: unknown): number {
  const n = safeNum(value);
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** round6 — FX rates are stored as `numeric(14,6)`. */
export function round6(value: unknown): number {
  const n = safeNum(value);
  return Math.round((n + Number.EPSILON) * 1e6) / 1e6;
}

export interface CurrencyMeta {
  code: string;
  symbol: string;
  locale: string;
  decimals: number;
  name: string;
}

export const CURRENCIES: Record<string, CurrencyMeta> = {
  USD: { code: 'USD', symbol: '$',   locale: 'en-US', decimals: 2, name: 'US Dollar' },
  INR: { code: 'INR', symbol: '₹',   locale: 'en-IN', decimals: 2, name: 'Indian Rupee' },
  EUR: { code: 'EUR', symbol: '€',   locale: 'en-IE', decimals: 2, name: 'Euro' },
  GBP: { code: 'GBP', symbol: '£',   locale: 'en-GB', decimals: 2, name: 'British Pound' },
  AED: { code: 'AED', symbol: 'د.إ', locale: 'en-AE', decimals: 2, name: 'UAE Dirham' },
  SGD: { code: 'SGD', symbol: 'S$',  locale: 'en-SG', decimals: 2, name: 'Singapore Dollar' },
  AUD: { code: 'AUD', symbol: 'A$',  locale: 'en-AU', decimals: 2, name: 'Australian Dollar' },
  CAD: { code: 'CAD', symbol: 'C$',  locale: 'en-CA', decimals: 2, name: 'Canadian Dollar' },
  JPY: { code: 'JPY', symbol: '¥',   locale: 'ja-JP', decimals: 0, name: 'Japanese Yen' },
  // East Africa
  KES: { code: 'KES', symbol: 'KSh', locale: 'en-KE', decimals: 2, name: 'Kenyan Shilling' },
  TZS: { code: 'TZS', symbol: 'TSh', locale: 'en-TZ', decimals: 0, name: 'Tanzanian Shilling' },
  UGX: { code: 'UGX', symbol: 'USh', locale: 'en-UG', decimals: 0, name: 'Ugandan Shilling' },
  RWF: { code: 'RWF', symbol: 'FRw', locale: 'en-RW', decimals: 0, name: 'Rwandan Franc' },
  ETB: { code: 'ETB', symbol: 'Br',  locale: 'en-ET', decimals: 2, name: 'Ethiopian Birr' },
};

export const CURRENCY_LIST = Object.values(CURRENCIES);

export function currencySymbol(code?: string | null): string {
  if (!code) return '$';
  return CURRENCIES[code]?.symbol || code;
}

/** Format an amount for display in its native currency. */
export function formatMoney(
  amount: number | string | null | undefined,
  currency: string = BASE_CURRENCY,
): string {
  if (amount == null || amount === '') return '—';
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(n)) return '—';
  const meta = CURRENCIES[currency] || CURRENCIES[BASE_CURRENCY];
  try {
    return new Intl.NumberFormat(meta.locale, {
      style: 'currency',
      currency: meta.code,
      maximumFractionDigits: meta.decimals,
    }).format(n);
  } catch {
    return `${meta.symbol}${n.toFixed(meta.decimals)}`;
  }
}

/** Format a USD/base-currency amount (KPI tiles, ledger totals). */
export function formatBase(amount: number | string | null | undefined): string {
  return formatMoney(amount, BASE_CURRENCY);
}

/**
 * FX convention across the whole application: a stored rate means
 * "1 BASE = N local" (e.g. 1 USD = 83 INR). Base amounts therefore DIVIDE
 * by the rate and local amounts MULTIPLY. The DB triggers
 * (receipts_inherit_fx, expenses_freeze_fx) use the same direction.
 */
export function convertToBase(amountLocal: number, fxRate: number): number {
  if (!fxRate) return amountLocal;
  return amountLocal / fxRate;
}

export function convertFromBase(amountBase: number, fxRate: number): number {
  return amountBase * (fxRate || 1);
}

// ---- App-level currency settings (cached) ---------------------------------

export interface GlobalSettings {
  /** Accounting base — always USD; roll-ups are stored in it. */
  base_currency: string;
  /** Currency new invoices/estimates start in when the organisation has none. */
  default_currency?: string;
  default_fx: Record<string, number>;
  /** ISO timestamp when default_fx was last refreshed from the live source. */
  default_fx_updated_at?: string | null;
}

let cached: GlobalSettings | null = null;
let pending: Promise<GlobalSettings> | null = null;

const FALLBACK: GlobalSettings = {
  base_currency: 'USD',
  // Stored as: 1 USD = N local currency (natural data-entry direction).
  default_fx: {
    USD: 1, INR: 83, EUR: 0.92, GBP: 0.79, AED: 3.67, SGD: 1.34, AUD: 1.52, CAD: 1.36, JPY: 150,
    KES: 129, TZS: 2700, UGX: 3700, RWF: 1400, ETB: 120,
  },
};

export async function getCurrencySettings(): Promise<GlobalSettings> {
  if (cached) return cached;
  if (pending) return pending;
  pending = (async () => {
    const { data } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', 'global')
      .maybeSingle();
    const value = (data?.value || {}) as Partial<GlobalSettings>;
    cached = {
      base_currency: value.base_currency || FALLBACK.base_currency,
      default_currency: value.default_currency || value.base_currency || FALLBACK.base_currency,
      default_fx: { ...FALLBACK.default_fx, ...(value.default_fx || {}) },
      default_fx_updated_at: value.default_fx_updated_at ?? null,
    };
    return cached;
  })();
  return pending;
}

export function getDefaultFx(currency: string, settings?: GlobalSettings | null): number {
  const fx = settings?.default_fx || cached?.default_fx || FALLBACK.default_fx;
  return fx[currency] ?? 1;
}

export type LiveFxSnapshot = {
  rates: Record<string, number>;
  rate_date: string;
  source: string;
};

/** Resolve the rate that will be frozen when a money record is saved. */
export async function resolveFxAtSave(
  currency: string,
  currentRate: number,
  currentSource: string,
  fetchLive: () => Promise<LiveFxSnapshot | null>,
): Promise<{ rate: number; source: string; capturedAt: string }> {
  const capturedAt = new Date().toISOString();
  if (currency === BASE_CURRENCY) return { rate: 1, source: 'base currency', capturedAt };

  if (currentSource === 'entered manually' && Number.isFinite(currentRate) && currentRate > 0 && currentRate !== 1) {
    return { rate: round6(currentRate), source: currentSource, capturedAt };
  }

  try {
    const live = await fetchLive();
    const rate = live?.rates?.[currency];
    if (rate && rate > 0 && rate !== 1) {
      return {
        rate: round6(rate),
        source: `live market rate ${live.rate_date} (${live.source})`,
        capturedAt,
      };
    }
  } catch { /* use the saved workspace fallback */ }

  const settings = await getCurrencySettings();
  const fallback = round6(getDefaultFx(currency, settings));
  if (!Number.isFinite(fallback) || fallback <= 0 || fallback === 1) {
    throw new Error(`No valid exchange rate is available for ${currency}. Enter a custom FX rate.`);
  }
  return {
    rate: fallback,
    source: `workspace default rate${settings.default_fx_updated_at ? ` (updated ${settings.default_fx_updated_at.slice(0, 10)})` : ''}`,
    capturedAt,
  };
}

export function invalidateCurrencySettings() {
  cached = null;
  pending = null;
}

/**
 * Default billing currency for the signed-in person: the first organisation
 * they belong to that has one set, else the workspace default.
 */
export async function getPreferredCurrency(orgIds: string[]): Promise<string> {
  const settings = await getCurrencySettings();
  if (orgIds.length) {
    const { data } = await supabase
      .from('organisations')
      .select('id, default_currency')
      .in('id', orgIds)
      .limit(50);
    const hit = (data || []).find((o: any) => o.default_currency && CURRENCIES[o.default_currency]);
    if (hit) return (hit as any).default_currency as string;
  }
  return settings.default_currency && CURRENCIES[settings.default_currency]
    ? settings.default_currency
    : BASE_CURRENCY;
}

/** Payment methods offered when recording a receipt. `value` is what is stored. */
export const PAYMENT_METHODS: { value: string; label: string; refHint: string; refRequired?: boolean }[] = [
  { value: 'cash', label: 'Cash', refHint: 'Optional' },
  { value: 'upi', label: 'UPI', refHint: 'UPI transaction ID' },
  { value: 'mobile_money', label: 'M-Pesa / Mobile Money', refHint: 'Transaction code, e.g. QHD45RT89X', refRequired: true },
  { value: 'card', label: 'Card', refHint: 'Last 4 digits / approval code' },
  { value: 'neft', label: 'Bank transfer (NEFT/RTGS/EFT)', refHint: 'Bank reference' },
  { value: 'wire', label: 'Wire transfer', refHint: 'SWIFT reference' },
  { value: 'cheque', label: 'Cheque', refHint: 'Cheque number' },
  { value: 'other', label: 'Other', refHint: 'Reference' },
];

export function paymentMethodLabel(value?: string | null): string {
  if (!value) return '—';
  const aliases: Record<string, string> = { bank_transfer: 'neft', 'bank transfer': 'neft', mpesa: 'mobile_money', 'm-pesa': 'mobile_money' };
  const raw = value.toLowerCase();
  const v = aliases[raw] || raw;
  return PAYMENT_METHODS.find((m) => m.value === v || m.label.toLowerCase() === v)?.label || value;
}
