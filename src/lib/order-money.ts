/** Order amounts are stored as USD snapshots. */
export function orderDisplayAmount(amountUsd: number | null, currency: string | null, rate: number | null) {
  const amount = amountUsd ?? 0;
  if (currency && currency !== 'USD' && rate !== null && Number.isFinite(rate) && rate > 0) {
    return { amount: amount * rate, currency };
  }
  return { amount, currency: 'USD' };
}