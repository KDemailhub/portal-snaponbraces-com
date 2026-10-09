/** Order amounts are stored as USD snapshots. */
export function orderDisplayAmount(amountUsd: number | null, currency: string | null, rate: number | null) {
  return { amount: amountUsd ?? 0, currency: currency || 'USD' };
}