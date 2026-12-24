import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reconcileTransaction } from '@/lib/pix-reconciliation.server';
const m = vi.hoisted(() => ({ from: vi.fn(), verify: vi.fn(), find: vi.fn(), queue: vi.fn(), deliver: vi.fn(), confirm: vi.fn(), tracked: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { from: m.from } }));
vi.mock('@/lib/pagap.server', () => ({ verifyPagapTransaction: m.verify }));
vi.mock('@/lib/utmify-delivery.server', () => ({ findStoredOrder: m.find, queueVerifiedStatus: m.queue, deliverStoredOrder: m.deliver }));
vi.mock('@/lib/pix-rate-limit.server', () => ({ confirmPixChargePaid: m.confirm, isTrackedPixCharge: m.tracked }));
beforeEach(() => {
  vi.resetAllMocks();
  const chain = { select: vi.fn(), eq: vi.fn(), update: vi.fn(), maybeSingle: vi.fn(async () => ({ data: { gateway: 'pagap', amount_cents: 9892 }, error: null })), then: (resolve: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve) };
  chain.select.mockReturnValue(chain); chain.eq.mockReturnValue(chain); chain.update.mockReturnValue(chain); m.from.mockReturnValue(chain);
  m.find.mockResolvedValue({ id: 'order-1' }); m.deliver.mockResolvedValue(true); m.queue.mockResolvedValue('order-1');
});
describe('Provider-confirmed reconciliation without a browser', () => {
  it('reports paid only after consulting Pagap and continues if resetting the limit fails', async () => {
    m.verify.mockResolvedValue({ status: 'paid', amount: 98.92, paid_at: '2026-12-24T16:00:00Z' }); m.confirm.mockRejectedValue(new Error('reset failed'));
    expect(await reconcileTransaction('txn_test', 'paid')).toBe(true);
    expect(m.queue).toHaveBeenCalledWith('txn_test', 'paid', 98.92, '2026-12-24T16:00:00Z'); expect(m.deliver).toHaveBeenCalledWith('order-1');
  });
  it('rejects a paid notification when the authenticated provider still says pending', async () => {
    m.verify.mockResolvedValue({ status: 'pending', amount: 98.92 });
    await expect(reconcileTransaction('txn_test', 'paid')).rejects.toThrow('not confirmed'); expect(m.queue).not.toHaveBeenCalled();
  });
  it('does not treat expiry as payment or refusal', async () => {
    m.verify.mockResolvedValue({ status: 'expired', amount: 98.92 });
    await reconcileTransaction('txn_test'); expect(m.queue).toHaveBeenCalledWith('txn_test', 'waiting_payment', 98.92, null); expect(m.confirm).not.toHaveBeenCalled();
  });
  it('reports a refund only after the provider confirms refunded', async () => {
    m.verify.mockResolvedValue({ status: 'refunded', amount: 98.92, paid_at: '2026-12-24T16:00:00Z' });
    await reconcileTransaction('txn_test', 'refunded'); expect(m.queue).toHaveBeenCalledWith('txn_test', 'refunded', 98.92, '2026-12-24T16:00:00Z');
  });
});
