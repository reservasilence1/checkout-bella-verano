import { createWorkflow } from '@lovable.dev/workflows-sdk';
import { z } from 'zod';
import { processPagapReceipt } from '@/lib/pix-reconciliation.server';

export const pagapWebhook = createWorkflow({
  id: 'pagap-webhook', version: 'v1',
  description: 'Confere um aviso assinado da Pagap e informa a venda à UTMify.',
  input: z.object({ receiptId: z.string().uuid() }),
}).handler(async (ctx) => {
  await ctx.step('verify-and-report', () => processPagapReceipt(ctx.input.receiptId), {
    retry: { maxAttempts: 12, backoff: 'exponential', baseMs: 30000 },
    meta: { title: 'Confirmar aviso na Pagap', description: 'Consulta a transação na Pagap, registra seu estado real e envia as campanhas salvas à UTMify, sem depender do comprador.' },
  });
});
