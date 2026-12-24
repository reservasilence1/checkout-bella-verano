import { chunkTransactionIds, type CatchUpResult } from './pix-sales-catch-up.server';
import { deliverStoredOrder, findStoredOrder, queueVerifiedStatus } from './utmify-delivery.server';

/** Verify against the charge's original provider, never the current gateway selection. */
export async function reconcileTransaction(transactionId: string, expectedEvent?: string, signedPaidAt: string | null = null): Promise<boolean> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const charge = await supabaseAdmin.from('payment_gateway_charges').select('gateway,amount_cents').eq('transaction_id', transactionId).maybeSingle();
  if (charge.error) throw new Error('Charge lookup failed.');
  const order = await findStoredOrder(transactionId);
  const { isTrackedPixCharge, confirmPixChargePaid } = await import('./pix-rate-limit.server');
  if (!order && !charge.data && !(await isTrackedPixCharge(transactionId))) return true;
  if (expectedEvent && charge.data?.gateway === 'duttyfy') throw new Error('Webhook provider does not match the charge.');
  let status: string, amount: number, paidAt: string | null;
  if (charge.data?.gateway === 'duttyfy') {
    const { getDuttyfyStatus } = await import('./duttyfy.server');
    const payment = await getDuttyfyStatus(transactionId);
    status = payment.status; amount = charge.data.amount_cents / 100; paidAt = payment.paidAt;
  } else {
    const { verifyPagapTransaction } = await import('./pagap.server');
    const payment = await verifyPagapTransaction(transactionId);
    status = payment.status; amount = payment.amount; paidAt = payment.paid_at ?? signedPaidAt;
  }
  if (expectedEvent === 'paid' && status !== 'paid' && status !== 'refunded') throw new Error('Provider has not confirmed payment yet.');
  if (expectedEvent === 'refunded' && status !== 'refunded') throw new Error('Provider has not confirmed refund yet.');
  if (status === 'paid') {
    // Independent from reporting: a reset failure must not suppress the sale.
    try { await confirmPixChargePaid(transactionId, paidAt); }
    catch { console.error('[UTMIFY INTEGRATION] Limit reset needs another check.'); }
  }
  if (!order) return true; // Freight adjustment is not a second sale.
  if (status === 'paid' || status === 'refunded') {
    await queueVerifiedStatus(transactionId, status, amount, paidAt);
    const update = await supabaseAdmin.from('payment_gateway_charges').update({ status, paid_at: paidAt, updated_at: new Date().toISOString() }).eq('transaction_id', transactionId);
    if (update.error) console.error('[UTMIFY INTEGRATION] Charge state update needs recovery.');
  } else {
    // Expiry is not a refusal. Recover creation delivery without downgrading a paid order.
    await queueVerifiedStatus(transactionId, 'waiting_payment', amount, null);
  }
  return deliverStoredOrder(order.id);
}

export async function loadRecoveryChunks() {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const result = await supabaseAdmin.rpc('utmify_recovery_orders');
  if (result.error) throw new Error('Could not load recovery orders.');
  return chunkTransactionIds((result.data ?? []).map(row => row.transaction_id), 10);
}
export async function reconcileRecoveryChunk(ids: readonly string[]): Promise<CatchUpResult> {
  const result = { checked: 0, reported: 0, failed: 0 };
  for (const id of ids) {
    result.checked++;
    try { if (await reconcileTransaction(id)) result.reported++; else result.failed++; }
    catch { result.failed++; console.error('[UTMIFY INTEGRATION] Order recovery failed; remains available for another check.'); }
  }
  return result;
}

export async function processPagapReceipt(receiptId: string): Promise<void> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const receipt = await supabaseAdmin.from('pagap_webhook_receipts').select('transaction_id,event,paid_at,processed_at').eq('id', receiptId).single();
  if (receipt.error) throw new Error('Could not read webhook receipt.');
  if (receipt.data.processed_at) return;
  if (!(await reconcileTransaction(receipt.data.transaction_id, receipt.data.event, receipt.data.paid_at))) throw new Error('Webhook reporting remains pending.');
  const updated = await supabaseAdmin.from('pagap_webhook_receipts').update({ processed_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() }).eq('id', receiptId);
  if (updated.error) throw new Error('Could not mark webhook processed.');
}

export async function recoverPagapReceipts(): Promise<void> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const rows = await supabaseAdmin.from('pagap_webhook_receipts').select('id').is('processed_at', null).order('created_at').order('id').limit(20);
  if (rows.error) throw new Error('Could not read pending webhooks.');
  for (const row of rows.data ?? []) {
    try { await processPagapReceipt(row.id); }
    catch { console.error('[UTMIFY INTEGRATION] Signed receipt remains pending.'); }
  }
}
