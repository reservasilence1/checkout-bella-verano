import { createWorkflow } from "@lovable.dev/workflows-sdk";
import { loadUnreportedOrderChunks, reconcileOrderChunk } from "@/lib/pix-sales-catch-up.server";

/** Reports paid Pix sales that the payment page could not report because the buyer had left it. */
export const pixSalesCatchUp = createWorkflow({
  id: "pix-sales-catch-up",
  version: "v1",
  description: "Envia à UTMify as vendas Pix pagas que ainda não foram registradas como pagas.",
}).handler(async (ctx) => {
  const chunks = await ctx.step("load-unreported-orders", () => loadUnreportedOrderChunks(), {
    retry: { maxAttempts: 3, backoff: "exponential", baseMs: 1000 },
    meta: {
      title: "Listar pedidos sem confirmação",
      description: `Lê os pedidos do checkout que ainda não foram informados à UTMify como pagos.
- Considera apenas pedidos criados nas últimas 3 horas.
- Deixa de fora os pedidos já informados como pagos.
- Para em 200 pedidos por execução, começando pelos mais antigos.`,
    },
  });

  for (const chunk of chunks) {
    await ctx.step(`check-payments-${chunk.id}`, () => reconcileOrderChunk(chunk.transactionIds), {
      timeout: 360000,
      meta: {
        title: "Conferir pagamentos e avisar a UTMify",
        description: `Consulta cada pedido no serviço de pagamento que gerou o Pix e envia a venda paga à UTMify.
- Só envia a venda quando o serviço de pagamento confirma o pagamento.
- Não altera pedidos ainda pendentes ou expirados.
- Usa as campanhas e os dados salvos quando o Pix foi gerado.
- Uma venda já informada nunca é enviada de novo.`,
        group: { id: "payment-checks", label: "Grupos de pedidos conferidos" },
      },
    });
  }
});
