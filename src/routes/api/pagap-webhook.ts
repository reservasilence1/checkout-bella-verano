import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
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
        const webhookSecret = process.env["PAGAP_WEBHOOK_SECRET"];
        if (!webhookSecret) {
          console.error("[PAGAP WEBHOOK] Secret is not configured.");
          return Response.json({ error: "Webhook authentication is not configured." }, { status: 503 });
        }

        const authorization = request.headers.get("authorization");
        const providedSecret =
          request.headers.get("x-webhook-secret") ??
          (authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : null);
        const expectedBytes = Buffer.from(webhookSecret);
        const providedBytes = Buffer.from(providedSecret ?? "");

        if (
          !providedSecret ||
          expectedBytes.length !== providedBytes.length ||
          !timingSafeEqual(expectedBytes, providedBytes)
        ) {
          return Response.json({ error: "Unauthorized." }, { status: 401 });
        }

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
          const { confirmPixChargePaid, isPixChargePending, isTrackedPixCharge } = await import("@/lib/pix-rate-limit.server");
          if (!order && !(await isTrackedPixCharge(id.data.transactionId))) {
            console.error("[UTMIFY INTEGRATION] Webhook received for an unknown order.");
            return Response.json({ error: "Order not found." }, { status: 404 });
          }

          const transaction = await verifyPagapTransaction(id.data.transactionId);
          if (transaction.status !== "paid") {
            console.warn("[UTMIFY INTEGRATION] Pagap has not confirmed this payment yet.");
            return Response.json({ error: "Payment is not confirmed by Pagap." }, { status: 503 });
          }

          // Pagap confirmed the payment: free the payer's Pix limit. A repeated notification
          // finds the charge already marked paid and does not reset anything again.
          const limitReset = await confirmPixChargePaid(id.data.transactionId, transaction.paid_at ?? null);
          // Charges without a stored order (the freight adjustment) have nothing to report.
          if (!order) {
            // A reset that failed leaves the charge pending: ask Pagap to notify again.
            if (!limitReset && (await isPixChargePending(id.data.transactionId))) {
              return Response.json({ error: "Limit reset will be retried." }, { status: 503 });
            }
            return Response.json({ received: true, limitReset });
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