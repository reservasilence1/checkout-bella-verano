import { createWorkflow } from "@lovable.dev/workflows-sdk";
import { loadRecoveryChunks, reconcileRecoveryChunk, recoverPagapReceipts } from "@/lib/pix-reconciliation.server";

/** Reports paid Pix sales that the payment page could not report because the buyer had left it. */
export const pixSalesCatchUp = createWorkflow({
  id: "pix-sales-catch-up",
  version: "v2",
  description: "Envia à UTMify as vendas Pix pagas que ainda não foram registradas como pagas.",
}).handler(async (ctx) => {
  const chunks = await ctx.step("load-unreported-orders", () => loadRecoveryChunks(), {
    retry: { maxAttempts: 3, backoff: "exponential", baseMs: 1000 },
    meta: {
      title: "Listar pedidos sem confirmação",
      description: `Lê os pedidos do checkout que ainda não foram informados à UTMify como pagos.
- Não descarta falhas antigas por idade.
- Alterna os pedidos por última conferência para evitar filas presas.
- Confere até 200 pedidos por execução e também verifica reembolsos.`,
    },
  });

  await ctx.step("recover-signed-receipts", () => recoverPagapReceipts(), {
    timeout: 600000,
    meta: { title: "Recuperar avisos assinados", description: "Reprocessa até 20 avisos autenticados que ainda não terminaram, inclusive após indisponibilidade da UTMify." },
  });

  for (const chunk of chunks) {
    await ctx.step(`check-payments-${chunk.id}`, () => reconcileRecoveryChunk(chunk.transactionIds), {
      timeout: 360000,
      meta: {
        title: "Conferir pagamentos e avisar a UTMify",
        description: `Consulta cada pedido no serviço de pagamento que gerou o Pix e envia a venda paga à UTMify.
- Só envia a venda quando o serviço de pagamento confirma o pagamento.
- Não transforma pedidos pendentes ou expirados em pagos.
- Usa as campanhas e os dados salvos quando o Pix foi gerado.
- Uma venda já informada nunca é enviada de novo.`,
        group: { id: "payment-checks", label: "Grupos de pedidos conferidos" },
      },
    });
  }
});
