import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deliverStoredOrder, queueVerifiedStatus, sendOrder } from '@/lib/utmify-delivery.server';
import { prepareUtmifyOrder } from '@/lib/utmify-order.server';
import { calculatePixOrder, type PixPaymentInput } from '@/lib/pix-payment';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: mocks }));
function storedRow(payload: Record<string, unknown>, approvedAt: string | null = null) {
  return { id: '00000000-0000-4000-8000-000000000001', transaction_id: 'txn_original', order_payload: payload, payment_status: 'waiting_payment', approved_at: approvedAt, refunded_at: null, paid_reported_at: null };
}
function lookup(data: unknown, error: unknown = null) {
  const chain = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(async () => ({ data, error })) };
  chain.select.mockReturnValue(chain); chain.eq.mockReturnValue(chain);
  return chain;
}
const payload = { orderId: 'original-order', trackingParameters: { utm_source: 'facebook', utm_campaign: 'teste_123' }, commission: { totalPriceInCents: 9892 }, products: [{ id: '4000', quantity: 1, priceInCents: 9892 }] };

beforeEach(() => {
  vi.resetAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  vi.stubEnv('UTMIFY_API_TOKEN', crypto.randomUUID());
});

describe('Persistent UTMify delivery', () => {
  it('queues the saved campaign and order ID, not current browser attribution, on confirmed payment', async () => {
    mocks.from.mockReturnValue(lookup(storedRow(payload)));
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    await queueVerifiedStatus('txn_original', 'paid', 98.92, '2026-12-24T16:00:00Z');
    expect(mocks.rpc).toHaveBeenCalledWith('utmify_queue_event', expect.objectContaining({ p_status: 'paid', p_payload: { ...payload, status: 'paid', approvedDate: '2026-12-24 16:00:00', refundedAt: null } }));
  });
  it('does not invent an approval date when the provider omits it', async () => {
    mocks.from.mockReturnValue(lookup(storedRow(payload))); mocks.rpc.mockResolvedValue({ data: true, error: null });
    await queueVerifiedStatus('txn_original', 'paid', 98.92, null);
    expect(mocks.rpc).toHaveBeenCalledWith('utmify_queue_event', expect.objectContaining({ p_payload: expect.objectContaining({ approvedDate: null }) }));
  });
  it('rejects a provider amount that differs from the saved catalog total', async () => {
    mocks.from.mockReturnValue(lookup(storedRow(payload)));
    await expect(queueVerifiedStatus('txn_original', 'paid', 1, null)).rejects.toThrow('amount');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('keeps the same order ID and original approval date on refunds', async () => {
    mocks.from.mockReturnValue(lookup(storedRow(payload, '2026-12-24T16:00:00Z'))); mocks.rpc.mockResolvedValue({ data: true, error: null });
    await queueVerifiedStatus('txn_original', 'refunded', 98.92, null, '2026-12-24T18:00:00Z');
    expect(mocks.rpc).toHaveBeenCalledWith('utmify_queue_event', expect.objectContaining({ p_payload: expect.objectContaining({ orderId: 'original-order', approvedDate: '2026-12-24 16:00:00', refundedAt: '2026-12-24 18:00:00', status: 'refunded' }) }));
  });
  it('sends only the claimed persisted snapshot and marks success after HTTP succeeds', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{}', { status: 200 })); vi.stubGlobal('fetch', fetcher);
    mocks.rpc.mockResolvedValueOnce({ data: [{ id: 'event-1', payload: { ...payload, status: 'paid' } }], error: null }).mockResolvedValueOnce({ data: true, error: null });
    expect(await deliverStoredOrder('order-1')).toBe(true);
    const request = fetcher.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body))).toEqual({ ...payload, status: 'paid' });
    expect(mocks.rpc).toHaveBeenLastCalledWith('utmify_finish_event', expect.objectContaining({ p_success: true, p_http_status: 200 }));
  });
  it('does not send concurrently when the database lease belongs to another caller', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    const chain = { select: vi.fn(), eq: vi.fn(), single: vi.fn(async () => ({ data: { report_token: 'in-flight', payment_status: 'paid' }, error: null })) };
    chain.select.mockReturnValue(chain); chain.eq.mockReturnValue(chain); mocks.from.mockReturnValue(chain);
    expect(await deliverStoredOrder('order-1')).toBe(false); expect(fetcher).not.toHaveBeenCalled();
  });
  it('records a failed attempt without marking it delivered so a later call retries', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 503 })).mockResolvedValueOnce(new Response('{}', { status: 200 })); vi.stubGlobal('fetch', fetcher);
    mocks.rpc.mockImplementation(async (name: string) => ({ data: name === 'utmify_claim_event' ? [{ id: 'event-1', payload }] : true, error: null }));
    expect(await deliverStoredOrder('order-1')).toBe(false);
    expect(mocks.rpc).toHaveBeenLastCalledWith('utmify_finish_event', expect.objectContaining({ p_success: false, p_http_status: 503, p_error: 'http_rejected' }));
    expect(await deliverStoredOrder('order-1')).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('does not log response bodies that can echo private information', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('private customer response', { status: 400 })));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendOrder(payload)).toEqual({ ok: false, httpStatus: 400, error: 'http_rejected' });
    expect(log.mock.calls.flat().join(' ')).not.toContain('private customer response'); log.mockRestore();
  });
  it('saves original tracking before any charge exists and fails closed when saving fails', async () => {
    const input: PixPaymentInput = { customerName: 'Cliente Teste', customerEmail: 'teste@example.com', customerPhone: '11999999999', customerDocument: '41836295782', postalCode: '01310100', address: 'Teste', addressNumber: '1', complement: '', neighborhood: 'Teste', city: 'Teste', state: 'SP', includeKit: true, kitId: 'kit1', kitQuantity: 1, extras: [], orderItems: [], helmetItems: [], bumpSelected: false, shippingId: 'free', coupon: '', tracking: { utm_source: 'facebook', utm_campaign: 'teste_123' } };
    const insert = vi.fn().mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: 'unavailable' } }); mocks.from.mockReturnValue({ insert });
    const order = calculatePixOrder(input);
    const id = await prepareUtmifyOrder(input, order.items, order.amount);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ id, transaction_id: `order_${id}`, order_payload: expect.objectContaining({ orderId: id, trackingParameters: expect.objectContaining({ utm_campaign: 'teste_123' }), products: [expect.objectContaining({ id: '4000', priceInCents: 9892 })] }) }));
    await expect(prepareUtmifyOrder(input, order.items, order.amount)).rejects.toThrow('Nenhum Pix');
  });
});
