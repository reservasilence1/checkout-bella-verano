import { createWorkflow } from '@lovable.dev/workflows-sdk';
import { z } from 'zod';
import { deliverStoredOrder } from '@/lib/utmify-delivery.server';

export const utmifyDelivery = createWorkflow({
  id: 'utmify-delivery', version: 'v1',
  description: 'Reenvia o estado confirmado de um pedido à UTMify sem depender do navegador.',
  input: z.object({ orderId: z.string().uuid() }),
}).handler(async (ctx) => {
  await ctx.step('deliver-order-status', async () => {
    if (!(await deliverStoredOrder(ctx.input.orderId))) throw new Error('Order delivery remains pending.');
    return { delivered: true };
  }, {
    retry: { maxAttempts: 12, backoff: 'exponential', baseMs: 30000 },
    meta: { title: 'Enviar pedido à UTMify', description: 'Envia o estado confirmado e as campanhas originais. Reenvia após falhas; nunca cria ou aprova pagamentos.' },
  });
});
