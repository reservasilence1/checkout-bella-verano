import type { Json } from '@/integrations/supabase/types';
import { utmifyDate, type UtmifyStatus } from './utmify';

export interface DeliveryResult { ok: boolean; httpStatus: number | null; error: string | null }
/** Never log provider bodies: they can echo customer data or credentials. */
export async function sendOrder(order: Record<string, unknown>): Promise<DeliveryResult> {
  const token = process.env['UTMIFY_API_TOKEN'];
  if (!token) return { ok: false, httpStatus: null, error: 'token_not_configured' };
  try {
    const response = await fetch('https://api.utmify.com.br/api-credentials/orders', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-token': token },
      body: JSON.stringify(order), signal: AbortSignal.timeout(10_000), redirect: 'manual',
    });
    console.info(`[UTMIFY INTEGRATION] HTTP ${response.status}; status ${String(order['status'])}.`);
    return { ok: response.ok, httpStatus: response.status, error: response.ok ? null : 'http_rejected' };
  } catch {
    console.error('[UTMIFY INTEGRATION] Request failed or timed out.');
    return { ok: false, httpStatus: null, error: 'network_or_timeout' };
  }
}

export async function findStoredOrder(transactionId: string) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const fields = 'id, transaction_id, order_payload, payment_status, approved_at, refunded_at, paid_reported_at' as const;
  const direct = await supabaseAdmin.from('utmify_orders').select(fields).eq('transaction_id', transactionId).maybeSingle();
  if (direct.error) throw new Error('Order lookup failed.');
  if (direct.data) return direct.data;
  const charge = await supabaseAdmin.from('payment_gateway_charges').select('utmify_order_id').eq('transaction_id', transactionId).maybeSingle();
  if (charge.error) throw new Error('Charge lookup failed.');
  if (!charge.data?.utmify_order_id) return null;
  const linked = await supabaseAdmin.from('utmify_orders').select(fields).eq('id', charge.data.utmify_order_id).maybeSingle();
  if (linked.error) throw new Error('Linked order lookup failed.');
  return linked.data;
}

/** One atomic, database-owned lease per order, not an in-memory lock. */
export async function deliverStoredOrder(orderId: string): Promise<boolean> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const token = crypto.randomUUID();
  const { data, error } = await supabaseAdmin.rpc('utmify_claim_event', { p_order_id: orderId, p_token: token });
  if (error) throw new Error('Could not reserve order delivery.');
  const event = data?.[0];
  if (!event) {
    const state = await supabaseAdmin.from('utmify_orders').select('payment_status, report_token').eq('id', orderId).single();
    if (state.error || state.data.report_token) return false;
    const pending = await supabaseAdmin.from('utmify_order_events').select('id', { count: 'exact', head: true }).eq('order_id', orderId).eq('status', state.data.payment_status).is('reported_at', null);
    if (pending.error) throw new Error('Could not read delivery state.');
    return pending.count === 0;
  }
  const result = await sendOrder(event.payload as Record<string, unknown>);
  const finished = await supabaseAdmin.rpc('utmify_finish_event', {
    p_event_id: event.id, p_token: token, p_success: result.ok,
    ...(result.httpStatus !== null ? { p_http_status: result.httpStatus } : {}),
    ...(result.error !== null ? { p_error: result.error } : {}),
  });
  if (finished.error || !finished.data) throw new Error('Could not record delivery result.');
  return result.ok;
}

/** Persist the verified transition first. External failure cannot undo payment. */
export async function queueVerifiedStatus(transactionId: string, status: UtmifyStatus, amount: number, paidAt: string | null, refundedAt: string | null = null): Promise<string | null> {
  const row = await findStoredOrder(transactionId);
  if (!row) return null;
  const saved = row.order_payload as Record<string, unknown>;
  const commission = saved['commission'] as Record<string, unknown> | undefined;
  const cents = Number(commission?.['totalPriceInCents']);
  if (!Number.isFinite(cents) || Math.abs(cents / 100 - amount) > 0.001) throw new Error('Verified amount does not match the stored order.');
  const validDate = (value: string | null): string | null => value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
  const approved = validDate(row.approved_at ?? paidAt);
  const refunded = validDate(row.refunded_at ?? refundedAt);
  const payload = { ...saved, status, approvedDate: approved ? utmifyDate(new Date(approved)) : null, refundedAt: refunded ? utmifyDate(new Date(refunded)) : null };
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const result = await supabaseAdmin.rpc('utmify_queue_event', { p_order_id: row.id, p_status: status, p_payload: payload as Json, ...(approved ? { p_approved_at: approved } : {}), ...(refunded ? { p_refunded_at: refunded } : {}) });
  if (result.error || !result.data) throw new Error('Could not persist confirmed payment status.');
  console.info(`[UTMIFY INTEGRATION] Confirmed ${status} recorded for order ${row.id}.`);
  return row.id;
}

/** A run per order retries delivery without the browser. No payment is created here. */
export async function startOrderDelivery(orderId: string, status: UtmifyStatus): Promise<void> {
  const { startRun } = await import('@lovable.dev/workflows-sdk');
  const { utmifyDelivery } = await import('./workflows/utmify-delivery');
  await startRun(utmifyDelivery, { orderId }, { idempotencyKey: `utm:${orderId}:${status}` });
}
