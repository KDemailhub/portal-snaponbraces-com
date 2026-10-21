import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: db }));
import { updateShipment } from './production';

describe('shipment delivery', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('uses one atomic delivery operation instead of independent shipment/job writes', async () => {
    db.rpc.mockResolvedValue({ data: { id: 'shipment-1', job_ids: ['job-1', 'job-2'] }, error: null });
    db.from.mockReturnValue({ update: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 'shipment-1' }], error: null }) }) }) });
    const result = await updateShipment('shipment-1', { status: 'delivered', delivery_date: '2026-10-20' });
    expect(db.rpc).toHaveBeenCalledWith('deliver_shipment', { _shipment_id: 'shipment-1', _delivery_date: '2026-10-20' });
    expect(db.from).not.toHaveBeenCalled();
    expect(result.saved).toBe(true);
  });

  it('reports an inaccessible linked job as a failed delivery, not a saved shipment', async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: 'Linked job unavailable' } });
    db.from.mockReturnValue({ update: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 'shipment-1' }], error: null }) }) }) });
    const result = await updateShipment('shipment-1', { status: 'delivered' });
    expect(result).toEqual({ saved: false, error: 'Linked job unavailable' });
  });
});