import type { PixCharge, PixStatusResult } from "./pix-payment";
import type { CheckoutKey, PaymentGateway } from "./payment-gateways";

export async function activeGateway(checkout: CheckoutKey): Promise<PaymentGateway> {
  const { readGatewaySettings, gatewayAvailability } = await import("./gateway-panel.server");
  const gateway = (await readGatewaySettings())[checkout];
  if (!gatewayAvailability()[gateway]) throw new Error("O serviço de pagamento selecionado não está configurado.");
  return gateway;
}
/** Persist provider identity before returning the charge; switching does not reroute existing Pix. */
export async function saveGatewayCharge(charge: PixCharge, gateway: PaymentGateway, checkout: CheckoutKey, orderId?: string): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  for (const attempt of [1, 2]) {
    const { error } = await supabaseAdmin.from("payment_gateway_charges").upsert({
      transaction_id: charge.transactionId, gateway, checkout_key: checkout,
      amount_cents: Math.round(charge.amount * 100), expires_at: charge.expiresAt,
      ...(orderId ? { utmify_order_id: orderId } : {}),
    }, { onConflict: "transaction_id", ignoreDuplicates: true });
    if (!error) return;
    if (attempt === 2) throw new Error("A cobrança foi criada, mas não pôde ser registrada. Verifique sua conta antes de gerar outro Pix.");
  }
}
/** Legacy txn_ charges remain Pagap. UUIDs must exist in our registry before any provider call. */
export async function duttyfyChargeStatus(transactionId: string, checkout: CheckoutKey): Promise<PixStatusResult | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: row, error } = await supabaseAdmin.from("payment_gateway_charges").select("gateway, checkout_key, amount_cents, status, paid_at, expires_at").eq("transaction_id", transactionId).maybeSingle();
  if (error) return { ok: false, error: "Não foi possível consultar esta cobrança agora." };
  if (!row) return transactionId.startsWith("txn_") ? null : { ok: false, error: "Cobrança não encontrada." };
  if (row.checkout_key !== checkout) return { ok: false, error: "Cobrança não encontrada nesta página." };
  if (row.gateway === "pagap") return null;
  const { getDuttyfyStatus } = await import("./duttyfy.server");
  const result = await getDuttyfyStatus(transactionId);
  if (result.status === "paid") {
    const { error: updateError } = await supabaseAdmin.from("payment_gateway_charges").update({ status: "paid", paid_at: result.paidAt, updated_at: new Date().toISOString() }).eq("transaction_id", transactionId).eq("status", "pending");
    if (updateError) return { ok: false, error: "Não foi possível registrar a confirmação agora." };
    const { confirmPixChargePaid } = await import("./pix-rate-limit.server");
    await confirmPixChargePaid(transactionId, result.paidAt);
    if (checkout === "order") {
      const { reportUtmifyPaidOrder } = await import("./utmify.server");
      await reportUtmifyPaidOrder(transactionId, result.paidAt, row.amount_cents / 100);
    }
  }
  if (result.status === "refunded" && checkout === "order") {
    const { reportUtmifyStatus } = await import("./utmify.server");
    await reportUtmifyStatus(transactionId, "refunded", result.paidAt, row.amount_cents / 100);
  }
  const status = result.status === "pending" && Date.parse(row.expires_at) <= Date.now() ? "expired" : result.status;
  return { ok: true, status, amount: row.amount_cents / 100, paidAt: result.paidAt };
}
