import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: db }));
vi.mock('@/lib/fx-rates.functions', () => ({ getLiveFxRates: vi.fn() }));
import { recordReceipt } from './billing';

describe('receipt posting', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it('posts the receipt and balance through one authorised transaction', async () => {
    const receipt = { id: 'receipt-1', amount: 5 };
    const invoice = { id: 'invoice-1', status: 'draft', balance_due: 25, is_locked: false };
    db.rpc.mockResolvedValue({ data: { receipt, invoice, replayed: false }, error: null });
    db.from.mockReturnValue({ insert: () => ({ select: () => ({ single: async () => ({ data: receipt, error: null }) }) }), update: () => ({ eq: async () => ({ error: null }) }) });
    const result = await recordReceipt({ invoiceId: 'invoice-1', amount: 5, paymentDate: '2026-10-21', paymentMethod: 'cash', idempotencyKey: 'attempt-1', invoiceUpdate: { status: 'paid', balance_due: 0, is_locked: true }, previousStatus: 'draft' });
    expect(db.rpc).toHaveBeenCalledWith('record_invoice_receipt', { _invoice_id: 'invoice-1', _amount: 5, _payment_date: '2026-10-21', _payment_method: 'cash', _reference_number: null, _notes: null, _idempotency_key: 'attempt-1' });
    expect(db.from).not.toHaveBeenCalled();
    expect(result).toMatchObject({ saved: true, data: receipt, invoice: { status: 'draft', balance_due: 25, is_locked: false } });
  });
  it('reports atomic failure without a separate receipt insert', async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: 'Invoice update denied' } });
    const result = await recordReceipt({ invoiceId: 'invoice-1', amount: 5, paymentDate: '2026-10-21', paymentMethod: 'cash', invoiceUpdate: { status: 'draft', balance_due: 25, is_locked: false }, previousStatus: 'draft' });
    expect(result).toMatchObject({ saved: false, error: 'Invoice update denied' });
    expect(db.from).not.toHaveBeenCalled();
  });
});