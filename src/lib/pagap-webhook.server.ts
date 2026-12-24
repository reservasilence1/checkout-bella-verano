import { z } from 'zod';
import { transactionIdSchema } from './pix-payment';
import { verifyPagapSignature } from './pagap-webhook-auth.server';

const schema = z.object({ event: z.enum(['pending', 'paid', 'refunded']), data: z.object({
  transaction_id: z.string(), paid_at: z.string().nullable().optional(),
}) });
/** Authenticate raw bytes and persist a minimal receipt before acknowledging delivery. */
export async function handlePagapWebhook(request: Request): Promise<Response> {
  const secret = process.env['PAGAP_WEBHOOK_SECRET'];
  if (!secret) return Response.json({ error: 'Webhook authentication is not configured.' }, { status: 503 });
  const raw = await request.text();
  if (!verifyPagapSignature(raw, request.headers.get('x-pagap-signature'), request.headers.get('x-pagap-timestamp'), secret)) return Response.json({ error: 'Unauthorized.' }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return Response.json({ error: 'Invalid JSON.' }, { status: 400 }); }
  const event = schema.safeParse(body);
  if (!event.success) return Response.json({ error: 'Invalid webhook payload.' }, { status: 400 });
  const id = transactionIdSchema.safeParse({ transactionId: event.data.data.transaction_id });
  if (!id.success || !id.data.transactionId.startsWith('txn_')) return Response.json({ error: 'Invalid transaction ID.' }, { status: 400 });
  const paid = event.data.data.paid_at;
  const paidAt = paid && Number.isFinite(Date.parse(paid)) ? new Date(paid).toISOString() : null;
  try {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const stored = await supabaseAdmin.from('pagap_webhook_receipts').upsert({ transaction_id: id.data.transactionId, event: event.data.event, paid_at: paidAt }, { onConflict: 'transaction_id,event', ignoreDuplicates: true });
    if (stored.error) throw new Error('Receipt persistence failed.');
    const row = await supabaseAdmin.from('pagap_webhook_receipts').select('id,processed_at').eq('transaction_id', id.data.transactionId).eq('event', event.data.event).single();
    if (row.error) throw new Error('Receipt lookup failed.');
    if (!row.data.processed_at) {
      const { startRun } = await import('@lovable.dev/workflows-sdk');
      const { pagapWebhook } = await import('./workflows/pagap-webhook');
      await startRun(pagapWebhook, { receiptId: row.data.id }, { idempotencyKey: `pagap:${row.data.id}` });
    }
    console.info(`[UTMIFY INTEGRATION] Signed Pagap ${event.data.event} receipt accepted.`);
    return Response.json({ received: true });
  } catch {
    console.error('[UTMIFY INTEGRATION] Webhook intake failed; provider should retry.');
    return Response.json({ error: 'Webhook will be retried.' }, { status: 503 });
  }
}
