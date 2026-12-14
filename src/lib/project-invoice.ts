/** Combined invoices retain one total; project totals use only explicitly linked lines. */
export function projectInvoiceAmounts(invoice: { patient_id?: string | null; amount_usd: number; balance_due?: number | null; items?: unknown }, projectId: string) {
  const invoiceTotal = Number(invoice.amount_usd) || 0;
  const invoiceBalance = Number(invoice.balance_due ?? invoiceTotal) || 0;
  if (invoice.patient_id === projectId || !Array.isArray(invoice.items)) return { total: invoiceTotal, balance: invoiceBalance, combined: false };
  const total = invoice.items.reduce((sum: number, item: unknown) => {
    if (!item || typeof item !== 'object') return sum;
    const line = item as Record<string, unknown>;
    if (line['patient_id'] !== projectId) return sum;
    const amount = line['source_net_amount'] != null ? Number(line['source_net_amount'])
      : Number(line['qty'] ?? 1) * Number(line['rate'] ?? 0) * (1 - Number(line['disc_pct'] ?? 0) / 100) * (1 + Number(line['gst_pct'] ?? 0) / 100);
    return Number.isFinite(amount) ? sum + amount : sum;
  }, 0);
  return { total: Math.round(total * 100) / 100, balance: invoiceTotal > 0 ? Math.round(invoiceBalance * total / invoiceTotal * 100) / 100 : 0, combined: true };
}

/** Only explicit UUID links may bring a combined bill into a project's list. */
export function projectInvoiceFilter(projectId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) throw new Error('Invalid project reference');
  return `patient_id.eq.${projectId},items.cs.[{"patient_id":"${projectId}"}]`;
}