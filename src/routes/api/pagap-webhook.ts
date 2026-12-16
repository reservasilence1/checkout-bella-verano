import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { transactionIdSchema } from "@/lib/pix-payment";
import { verifyPagapTransaction } from "@/lib/pagap.server";
import { reportUtmifyPaidOrder } from "@/lib/utmify.server";

const webhookSchema = z.object({
  event: z.string(),
  data: z.object({ transaction_id: z.string() }).passthrough(),
}).passthrough();

export const Route = createFileRoute("/api/pagap-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const parsed = webhookSchema.safeParse(body);
        if (!parsed.success) {
          return Response.json({ error: "Invalid webhook payload." }, { status: 400 });
        }

        if (parsed.data.event !== "paid") {
          return Response.json({ received: true, ignored: true });
        }

        const id = transactionIdSchema.safeParse({
          transactionId: parsed.data.data.transaction_id,
        });
        if (!id.success) {
          return Response.json({ error: "Invalid transaction ID." }, { status: 400 });
        }

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: order, error } = await supabaseAdmin
            .from("utmify_orders")
            .select("transaction_id")
            .eq("transaction_id", id.data.transactionId)
            .maybeSingle();

          if (error) {
            console.error("[UTMIFY INTEGRATION] Could not find stored order:", error.message);
            return Response.json({ error: "Order lookup failed." }, { status: 503 });
          }
          if (!order) {
            console.error("[UTMIFY INTEGRATION] Webhook received for an unknown order.");
            return Response.json({ error: "Order not found." }, { status: 404 });
          }

          const transaction = await verifyPagapTransaction(id.data.transactionId);
          if (transaction.status !== "paid") {
            console.warn("[UTMIFY INTEGRATION] Pagap has not confirmed this payment yet.");
            return Response.json({ error: "Payment is not confirmed by Pagap." }, { status: 503 });
          }

          const reported = await reportUtmifyPaidOrder(
            id.data.transactionId,
            transaction.paid_at ?? null,
            transaction.amount,
          );
          if (!reported) {
            return Response.json({ error: "UTMify reporting will be retried." }, { status: 503 });
          }

          return Response.json({ received: true, reported: true });
        } catch (error) {
          console.error(
            "[UTMIFY INTEGRATION] Webhook processing failed:",
            error instanceof Error ? error.message : "unknown error",
          );
          return Response.json({ error: "Webhook processing failed." }, { status: 503 });
        }
      },
    },
  },
});