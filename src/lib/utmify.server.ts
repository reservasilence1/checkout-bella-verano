import { utmifyDate } from "@/lib/utmify";

const UTMIFY_URL = "https://api.utmify.com.br/api-credentials/orders";

/** Sends one order event to UTMify. Failures are logged and never block the checkout. */
export async function sendUtmifyOrder(order: Record<string, unknown>): Promise<boolean> {
  const token = process.env["UTMIFY_API_TOKEN"];
  if (!token) {
    console.error("[UTMIFY INTEGRATION] UTMify token is not configured.");
    return false;
  }
  try {
    const response = await fetch(UTMIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-token": token },
      body: JSON.stringify(order),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error(`[UTMIFY INTEGRATION] UTMify request failed [${response.status}]: ${await response.text()}`);
      return false;
    }
    console.info(`[UTMIFY INTEGRATION] Order status sent successfully [${String(order["status"])}].`);
    return true;
  } catch (error) {
    console.error("[UTMIFY INTEGRATION] UTMify request did not complete:", error instanceof Error ? error.message : "unknown error");
    return false;
  }
}

/** Sends the paid update using the tracking and customer data saved for this order. */
export async function reportUtmifyPaidOrder(
  transactionId: string,
  paidAt: string | null,
  verifiedAmount: number,
): Promise<boolean> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("utmify_orders")
      .select("order_payload, paid_reported_at")
      .eq("transaction_id", transactionId)
      .maybeSingle();

    if (error || !row) {
      console.error("[UTMIFY INTEGRATION] Saved order was not available for paid reporting.");
      return false;
    }
    if (row.paid_reported_at) return true;

    const savedOrder = row.order_payload as unknown as Record<string, unknown>;
    const commission = savedOrder["commission"];
    const expectedCents =
      commission && typeof commission === "object" && "totalPriceInCents" in commission
        ? Number(commission.totalPriceInCents)
        : NaN;

    if (!Number.isFinite(expectedCents) || Math.abs(expectedCents / 100 - verifiedAmount) > 0.001) {
      console.error("[UTMIFY INTEGRATION] Verified Pagap amount does not match the saved order.");
      return false;
    }

    const approved = paidAt && Number.isFinite(Date.parse(paidAt)) ? new Date(paidAt) : new Date();
    const order = {
      ...savedOrder,
      status: "paid",
      approvedDate: utmifyDate(approved),
    };

    if (!(await sendUtmifyOrder(order))) return false;

    const now = new Date().toISOString();
    const { error: updateError } = await supabaseAdmin
      .from("utmify_orders")
      .update({ paid_reported_at: now, updated_at: now })
      .eq("transaction_id", transactionId);

    if (updateError) {
      console.error("[UTMIFY INTEGRATION] Could not record successful paid report:", updateError.message);
      return false;
    }
    return true;
  } catch (error) {
    console.error(
      "[UTMIFY INTEGRATION] Paid report failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return false;
  }
}
