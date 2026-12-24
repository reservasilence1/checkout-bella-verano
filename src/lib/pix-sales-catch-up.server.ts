/**
 * Catch-up for sales that were paid after the buyer left the payment page.
 * The payment page reports a paid Pix only while it stays open, so this module
 * asks the payment provider about every recent order that UTMify has not been told is paid.
 */

/** A Pix can be paid for 30 minutes; three hours leaves room for several hourly checks. */
export const CATCH_UP_WINDOW_MS = 3 * 60 * 60 * 1000;
/** Orders checked per workflow step, small enough to finish well inside the step timeout. */
export const CATCH_UP_CHUNK_SIZE = 20;
/** Upper bound of orders checked per run, so a traffic peak cannot outgrow the run. */
export const CATCH_UP_MAX_ORDERS = 200;

export interface CatchUpChunk {
  id: string;
  transactionIds: string[];
}

export interface CatchUpResult {
  checked: number;
  reported: number;
  failed: number;
}

export interface ProviderPaymentState {
  paid: boolean;
  paidAt: string | null;
  amount: number;
}

export interface CatchUpDeps {
  /** Reads the provider's own answer for one charge. */
  readPayment: (transactionId: string) => Promise<ProviderPaymentState>;
  /** Frees the payer's Pix limit after a confirmed payment. */
  confirmPaid: (transactionId: string, paidAt: string | null) => Promise<unknown>;
  /** Sends the paid update to UTMify; resolves false when it must be retried. */
  reportPaid: (transactionId: string, paidAt: string | null, amount: number) => Promise<boolean>;
}

/** Splits order IDs into numbered groups; pure, so it is safe to call anywhere. */
export function chunkTransactionIds(ids: readonly string[], size: number = CATCH_UP_CHUNK_SIZE): CatchUpChunk[] {
  if (!Number.isInteger(size) || size < 1) throw new Error("Chunk size must be a positive integer.");
  const chunks: CatchUpChunk[] = [];
  for (let start = 0; start < ids.length; start += size) {
    chunks.push({ id: String(chunks.length + 1), transactionIds: ids.slice(start, start + size) });
  }
  return chunks;
}

/**
 * Reports to UTMify every order of the list that the provider confirms as paid.
 * An unpaid order is left alone; one failing order never stops the others.
 */
export async function reconcileOrders(ids: readonly string[], deps: CatchUpDeps): Promise<CatchUpResult> {
  const result: CatchUpResult = { checked: 0, reported: 0, failed: 0 };
  for (const transactionId of ids) {
    result.checked += 1;
    try {
      const payment = await deps.readPayment(transactionId);
      if (!payment.paid) continue;
      await deps.confirmPaid(transactionId, payment.paidAt);
      if (await deps.reportPaid(transactionId, payment.paidAt, payment.amount)) result.reported += 1;
      else result.failed += 1;
    } catch (error) {
      result.failed += 1;
      console.error(
        "[UTMIFY INTEGRATION] Catch-up could not check an order:",
        error instanceof Error ? error.message : "unknown error",
      );
    }
  }
  return result;
}

/** Recent orders that UTMify has not been told are paid, oldest first, already grouped. */
export async function loadUnreportedOrderChunks(): Promise<CatchUpChunk[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const since = new Date(Date.now() - CATCH_UP_WINDOW_MS).toISOString();
  const { data, error } = await supabaseAdmin
    .from("utmify_orders")
    .select("transaction_id")
    .is("paid_reported_at", null)
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .order("transaction_id", { ascending: true })
    .limit(CATCH_UP_MAX_ORDERS);
  if (error) throw new Error(`Could not read unreported orders: ${error.message}`);
  return chunkTransactionIds((data ?? []).map((row) => row.transaction_id));
}

/** Reads the payment state from the provider that created the charge. */
async function readProviderPayment(transactionId: string): Promise<ProviderPaymentState> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: charge, error } = await supabaseAdmin
    .from("payment_gateway_charges")
    .select("gateway, amount_cents")
    .eq("transaction_id", transactionId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the charge provider: ${error.message}`);

  if (charge?.gateway === "duttyfy") {
    const { getDuttyfyStatus } = await import("@/lib/duttyfy.server");
    const status = await getDuttyfyStatus(transactionId);
    if (status.status === "paid") {
      const { error: updateError } = await supabaseAdmin
        .from("payment_gateway_charges")
        .update({ status: "paid", paid_at: status.paidAt, updated_at: new Date().toISOString() })
        .eq("transaction_id", transactionId)
        .eq("status", "pending");
      if (updateError) throw new Error(`Could not record the confirmation: ${updateError.message}`);
    }
    return { paid: status.status === "paid", paidAt: status.paidAt, amount: charge.amount_cents / 100 };
  }

  // Charges without a provider row are legacy Pagap charges.
  const { verifyPagapTransaction } = await import("@/lib/pagap.server");
  const transaction = await verifyPagapTransaction(transactionId);
  return { paid: transaction.status === "paid", paidAt: transaction.paid_at ?? null, amount: transaction.amount };
}

/** Checks one group of orders against the real provider and UTMify. */
export async function reconcileOrderChunk(transactionIds: readonly string[]): Promise<CatchUpResult> {
  const { confirmPixChargePaid } = await import("@/lib/pix-rate-limit.server");
  const { reportUtmifyPaidOrder } = await import("@/lib/utmify.server");
  return reconcileOrders(transactionIds, {
    readPayment: readProviderPayment,
    confirmPaid: confirmPixChargePaid,
    reportPaid: reportUtmifyPaidOrder,
  });
}
