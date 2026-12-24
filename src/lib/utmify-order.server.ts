import type { Json } from '@/integrations/supabase/types';
import { buildUtmifyOrder, normalizeTracking, utmifyDate } from './utmify';
import type { PixPaymentInput, PixOrderItem } from './pix-payment';
import { deliverStoredOrder, startOrderDelivery } from './utmify-delivery.server';

/** Save the original attribution before any non-idempotent provider call. */
export async function prepareUtmifyOrder(input: PixPaymentInput, items: PixOrderItem[], amount: number): Promise<string> {
  const id = crypto.randomUUID();
  const payload = buildUtmifyOrder({
    orderId: id, status: 'waiting_payment', createdAt: utmifyDate(new Date()), approvedDate: null,
    customer: { name: input.customerName, email: input.customerEmail, phone: input.customerPhone.replace(/\D/g, ''), document: input.customerDocument.replace(/\D/g, '') },
    items, amount, tracking: normalizeTracking(input.tracking),
  });
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const result = await supabaseAdmin.from('utmify_orders').insert({ id, transaction_id: `order_${id}`, order_payload: payload as NonNullable<Json> });
  if (result.error) throw new Error('Não foi possível salvar o pedido. Nenhum Pix foi solicitado; tente novamente.');
  console.info(`[UTMIFY INTEGRATION] Order ${id} created with its original tracking snapshot.`);
  return id;
}

/** Registry also links by UUID, so a failed transaction-id update does not lose attribution. */
export async function bindUtmifyOrder(id: string, transactionId: string): Promise<void> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const updated = await supabaseAdmin.from('utmify_orders').update({ transaction_id: transactionId, updated_at: new Date().toISOString() }).eq('id', id);
  if (updated.error) console.error('[UTMIFY INTEGRATION] Transaction binding needs repair; charge registry retains order link.');
  const row = await supabaseAdmin.from('utmify_orders').select('order_payload').eq('id', id).single();
  if (row.error) throw new Error('Could not read stored order.');
  const queued = await supabaseAdmin.rpc('utmify_queue_event', { p_order_id: id, p_status: 'waiting_payment', p_payload: row.data.order_payload });
  if (queued.error) throw new Error('Could not queue waiting order.');
  // Start first: a crash during the immediate request still leaves a durable retry.
  try { await startOrderDelivery(id, 'waiting_payment'); }
  catch { console.error('[UTMIFY INTEGRATION] Delivery run unavailable; hourly recovery remains enabled.'); }
  await deliverStoredOrder(id);
}
