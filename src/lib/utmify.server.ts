import { deliverStoredOrder, queueVerifiedStatus, sendOrder, startOrderDelivery } from './utmify-delivery.server';
import type { UtmifyStatus } from './utmify';

/** Kept for existing callers; persisted deliveries use deliverStoredOrder. */
export async function sendUtmifyOrder(order: Record<string, unknown>): Promise<boolean> {
  return (await sendOrder(order)).ok;
}

export async function reportUtmifyStatus(transactionId: string, status: UtmifyStatus, paidAt: string | null, amount: number, refundedAt: string | null = null): Promise<boolean> {
  try {
    const orderId = await queueVerifiedStatus(transactionId, status, amount, paidAt, refundedAt);
    if (!orderId) return false;
    const delivered = await deliverStoredOrder(orderId);
    if (!delivered) {
      try { await startOrderDelivery(orderId, status); }
      catch { console.error('[UTMIFY INTEGRATION] Retry could not start; stored event remains pending.'); }
    }
    return delivered;
  } catch {
    console.error('[UTMIFY INTEGRATION] Could not persist or deliver verified order status.');
    return false;
  }
}

/** Only callers that consulted the original payment provider may call this helper. */
export async function reportUtmifyPaidOrder(transactionId: string, paidAt: string | null, amount: number): Promise<boolean> {
  return reportUtmifyStatus(transactionId, 'paid', paidAt, amount);
}
