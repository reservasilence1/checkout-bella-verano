import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { validCpf } from "@/lib/storefront-data";
import {
  FREIGHT_ADJUSTMENT_AMOUNT,
  calculatePixOrder,
  isPayablePixPayload,
  pagapChargeSchema,
  pagapStatusSchema,
  pixPaymentInputSchema,
  providerChargeBody,
  transactionIdSchema,
  type PixChargeResult,
  type PixStatusResult,
} from "@/lib/pix-payment";
import { PIX_RATE_LIMIT_MESSAGE, type PixRateLimitState } from "@/lib/pix-rate-limit";
import { duttyfyChargeBody, type PaymentGateway } from "@/lib/payment-gateways";
import { buildUtmifyOrder, normalizeTracking, utmifyDate } from "@/lib/utmify";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/udc_pagap";
const STORE_URL = "https://kitferramenta4.lovable.app";

class PagapResponseError extends Error {
  constructor(readonly status: number, readonly providerBody: string) {
    super(`Pagap request failed [${status}]`);
  }
}

async function callPagap(path: string, gatewayKey: string, connectionKey: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(`${GATEWAY_URL}${path}`, {
    ...init,
    redirect: "manual",
    headers: {
      Authorization: `Bearer ${gatewayKey}`,
      "X-Connection-Api-Key": connectionKey,
      ...(init.method === "POST" ? { "Content-Type": "application/json" } : {}),
    },
  });
  const body = await response.text();
  if (!response.ok) {
    console.error(`Pagap request failed [${response.status}]: ${body}`);
    throw new PagapResponseError(response.status, body);
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new Error("Pagap returned a non-JSON response.");
  }
}

function providerMessage(error: PagapResponseError): string {
  try {
    const parsed: unknown = JSON.parse(error.providerBody);
    if (parsed && typeof parsed === "object" && "error" in parsed && typeof parsed.error === "string") return parsed.error;
  } catch {
    // The safe fallback below is used when the provider did not return JSON.
  }
  if (error.status === 429) return "Muitas cobranças foram criadas. Aguarde um minuto antes de tentar novamente.";
  if (error.status === 400 || error.status === 422) return "Confira os dados do pagador e do endereço.";
  return "Não foi possível gerar o Pix agora. Tente novamente em instantes.";
}

/** Saves the order with its UTMs and tells UTMify it awaits payment; never blocks the charge. */
async function recordUtmifyOrder(transactionId: string, order: Record<string, unknown>): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("utmify_orders").insert({ transaction_id: transactionId, order_payload: order as never });
    if (error) console.error("Could not save UTMify order:", error.message);
    const { sendUtmifyOrder } = await import("@/lib/utmify.server");
    await sendUtmifyOrder(order);
  } catch (error) {
    console.error("UTMify order recording failed:", error instanceof Error ? error.message : "unknown error");
  }
}

/** Reports a Pagap-confirmed payment to UTMify once per charge. */
async function reportUtmifyPaid(transactionId: string, paidAt: string | null, amount: number): Promise<void> {
  const { reportUtmifyPaidOrder } = await import("@/lib/utmify.server");
  await reportUtmifyPaidOrder(transactionId, paidAt, amount);
}

/** Frees the visitor's Pix limit once Pagap itself reports the charge as paid. */
async function releaseLimitAfterPayment(transactionId: string, paidAt: string | null): Promise<void> {
  const { confirmPixChargePaid } = await import("@/lib/pix-rate-limit.server");
  await confirmPixChargePaid(transactionId, paidAt);
}

const RATE_LIMITED: PixChargeResult = { ok: false, error: PIX_RATE_LIMIT_MESSAGE, code: "rate_limited" };

/** A refusal below 500 means the provider rejected the request and created no charge. */
const providerCreatedNothing = (error: unknown): boolean => error instanceof PagapResponseError && error.status < 500;

/** Lets the checkout show the block before the visitor tries to create a charge. */
export const getPixRateLimit = createServerFn({ method: "POST" }).handler(async (): Promise<PixRateLimitState> => {
  setResponseHeader("Cache-Control", "no-store");
  const { readPixRateLimit } = await import("@/lib/pix-rate-limit.server");
  return readPixRateLimit();
});

const freightPixPaymentInputSchema = z.object({
  customerName: z.string().trim().min(3).max(100),
  customerDocument: z.string().refine(validCpf, "CPF inválido"),
  customerEmail: z.string().trim().email().max(254),
  customerPhone: z.string().refine((value) => {
    const phone = value.replace(/\D/g, "");
    return /^\d{10,11}$/.test(phone) || /^55\d{10,11}$/.test(phone);
  }, "Telefone inválido"),
  postalCode: z.string().refine((value) => /^\d{8}$/.test(value.replace(/\D/g, "")), "CEP inválido"),
  address: z.string().trim().min(1).max(200),
  addressNumber: z.string().trim().min(1).max(20),
  complement: z.string().trim().max(100),
  neighborhood: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/).transform((value) => value.toUpperCase()),
  rawQuery: z.string().max(32768).optional(),
});

export const createFreightPixPayment = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => freightPixPaymentInputSchema.parse(input))
  .handler(async ({ data }): Promise<PixChargeResult> => {
    setResponseHeader("Cache-Control", "no-store");
    const gatewayService = await import("@/lib/payment-gateway.server");
    let selectedGateway: PaymentGateway;
    try { selectedGateway = await gatewayService.activeGateway("freight"); }
    catch (error) { return { ok: false, error: error instanceof Error ? error.message : "Não foi possível consultar o serviço de pagamento." }; }
    const gatewayKey = process.env["LOVABLE_API_KEY"];
    const connectionKey = process.env["UDC_PAGAP_API_KEY"];
    if (selectedGateway === "pagap" && (!gatewayKey || !connectionKey)) return { ok: false, error: "O serviço de pagamento não está configurado." };

    const phoneDigits = data.customerPhone.replace(/\D/g, "");
    const body = {
      amount: FREIGHT_ADJUSTMENT_AMOUNT,
      customer_name: data.customerName,
      customer_document: data.customerDocument.replace(/\D/g, ""),
      customer_email: data.customerEmail,
      customer_phone: phoneDigits.startsWith("55") && phoneDigits.length > 11 ? `+${phoneDigits}` : phoneDigits,
      customer_postal_code: data.postalCode.replace(/\D/g, ""),
      customer_address: data.address,
      customer_address_number: data.addressNumber,
      customer_complement: data.complement,
      customer_neighborhood: data.neighborhood,
      customer_city: data.city,
      customer_state: data.state,
      items: [{ name: "Ajuste de frete do pedido NR Capacetes", quantity: 1, price: FREIGHT_ADJUSTMENT_AMOUNT }],
      site_url: STORE_URL,
    };

    const rateLimit = await import("@/lib/pix-rate-limit.server");
    const attempt = await rateLimit.reservePixAttempt("freight");
    if (!attempt.allowed) return RATE_LIMITED;

    try {
      if (selectedGateway === "duttyfy") {
        const { createDuttyfyCharge } = await import("@/lib/duttyfy.server");
        const charge = await createDuttyfyCharge(duttyfyChargeBody(data, FREIGHT_ADJUSTMENT_AMOUNT, "Frete do pedido ASX Capacetes", data.rawQuery ?? ""));
        await rateLimit.attachPixCharge(attempt.chargeId, charge.transactionId);
        await gatewayService.saveGatewayCharge(charge, "duttyfy", "freight");
        return { ok: true, charge };
      }
      const raw = await callPagap("/create-pix-payment", gatewayKey!, connectionKey!, {
        method: "POST",
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(65_000),
      });
      const parsed = pagapChargeSchema.safeParse(raw);
      if (!parsed.success) return { ok: false, error: "A resposta do pagamento está incompleta. Verifique sua conta Pagap antes de tentar novamente." };
      await rateLimit.attachPixCharge(attempt.chargeId, parsed.data.transaction_id);
      const payload = parsed.data.pix_copy_paste ?? parsed.data.pix_qrcode ?? "";
      if (!isPayablePixPayload(payload)) return { ok: false, error: "A Pagap não retornou um código Pix válido." };
      if (Math.abs(parsed.data.amount - FREIGHT_ADJUSTMENT_AMOUNT) > 0.001) {
        console.error(`Pagap freight amount mismatch for ${parsed.data.transaction_id}.`);
        return { ok: false, error: "O valor retornado pelo pagamento não confere com o ajuste informado." };
      }
      await gatewayService.saveGatewayCharge({ transactionId: parsed.data.transaction_id, payload, expiresAt: parsed.data.expires_at, amount: parsed.data.amount }, "pagap", "freight");
      return {
        ok: true,
        charge: {
          transactionId: parsed.data.transaction_id,
          payload,
          expiresAt: parsed.data.expires_at,
          amount: parsed.data.amount,
        },
      };
    } catch (error) {
      if (selectedGateway === "duttyfy") {
        const { DuttyfyResponseError } = await import("@/lib/duttyfy.server");
        if (error instanceof DuttyfyResponseError) {
          if (error.status >= 400 && error.status < 500) await rateLimit.releasePixAttempt(attempt.chargeId);
          return { ok: false, error: error.status === 401 ? "A credencial Duttyfy precisa ser atualizada pelo responsável da loja." : "Não foi possível gerar o Pix na Duttyfy. Verifique sua conta antes de tentar novamente." };
        }
        return { ok: false, error: error instanceof Error ? error.message : "A cobrança não pôde ser concluída. Verifique sua conta antes de gerar outro Pix." };
      }
      if (providerCreatedNothing(error)) await rateLimit.releasePixAttempt(attempt.chargeId);
      if (error instanceof PagapResponseError) return { ok: false, error: providerMessage(error) };
      console.error("Pagap freight charge creation did not complete:", error instanceof Error ? error.message : "unknown error");
      return { ok: false, error: "A Pagap não respondeu. Verifique sua conta antes de tentar gerar outra cobrança." };
    }
  });

export const createPixPayment = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => pixPaymentInputSchema.parse(input))
  .handler(async ({ data }): Promise<PixChargeResult> => {
    setResponseHeader("Cache-Control", "no-store");
    const gatewayService = await import("@/lib/payment-gateway.server");
    let selectedGateway: PaymentGateway;
    try { selectedGateway = await gatewayService.activeGateway("order"); }
    catch (error) { return { ok: false, error: error instanceof Error ? error.message : "Não foi possível consultar o serviço de pagamento." }; }
    const gatewayKey = process.env["LOVABLE_API_KEY"];
    const connectionKey = process.env["UDC_PAGAP_API_KEY"];
    if (selectedGateway === "pagap" && (!gatewayKey || !connectionKey)) return { ok: false, error: "O serviço de pagamento não está configurado." };
    let expectedAmount: number;
    let orderItems: ReturnType<typeof calculatePixOrder>["items"];
    try {
      const order = calculatePixOrder(data);
      expectedAmount = order.amount;
      orderItems = order.items;
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Não foi possível calcular o pedido." };
    }
    const rateLimit = await import("@/lib/pix-rate-limit.server");
    const attempt = await rateLimit.reservePixAttempt("order");
    if (!attempt.allowed) return RATE_LIMITED;
    try {
      if (selectedGateway === "duttyfy") {
        const { createDuttyfyCharge } = await import("@/lib/duttyfy.server");
        const charge = await createDuttyfyCharge(duttyfyChargeBody(data, expectedAmount, "Pedido ASX Capacetes", data.rawQuery ?? ""));
        await rateLimit.attachPixCharge(attempt.chargeId, charge.transactionId);
        await gatewayService.saveGatewayCharge(charge, "duttyfy", "order");
        await recordUtmifyOrder(charge.transactionId, buildUtmifyOrder({
          orderId: charge.transactionId, status: "waiting_payment", createdAt: utmifyDate(new Date()), approvedDate: null,
          customer: { name: data.customerName, email: data.customerEmail, phone: data.customerPhone.replace(/\D/g, ""), document: data.customerDocument.replace(/\D/g, "") },
          items: orderItems, amount: charge.amount, tracking: normalizeTracking(data.tracking),
        }));
        return { ok: true, charge };
      }
      // No automatic retry: Pagap creates a new charge for every POST.
      const raw = await callPagap("/create-pix-payment", gatewayKey!, connectionKey!, {
        method: "POST",
        body: JSON.stringify(providerChargeBody(data, STORE_URL)),
        signal: AbortSignal.timeout(65_000),
      });
      const parsed = pagapChargeSchema.safeParse(raw);
      if (!parsed.success) return { ok: false, error: "A resposta do pagamento está incompleta. Não tente novamente antes de verificar sua conta Pagap." };
      await rateLimit.attachPixCharge(attempt.chargeId, parsed.data.transaction_id);
      const payload = parsed.data.pix_copy_paste ?? parsed.data.pix_qrcode ?? "";
      if (!isPayablePixPayload(payload)) return { ok: false, error: "A Pagap não retornou um código Pix válido." };
      if (Math.abs(parsed.data.amount - expectedAmount) > 0.001) {
        console.error(`Pagap amount mismatch for ${parsed.data.transaction_id}.`);
        return { ok: false, error: "O valor retornado pelo pagamento não confere com o carrinho." };
      }
      await gatewayService.saveGatewayCharge({ transactionId: parsed.data.transaction_id, payload, expiresAt: parsed.data.expires_at, amount: parsed.data.amount }, "pagap", "order");
      await recordUtmifyOrder(parsed.data.transaction_id, buildUtmifyOrder({
        orderId: parsed.data.transaction_id,
        status: "waiting_payment",
        createdAt: utmifyDate(new Date()),
        approvedDate: null,
        customer: {
          name: data.customerName,
          email: data.customerEmail,
          phone: data.customerPhone.replace(/\D/g, ""),
          document: data.customerDocument.replace(/\D/g, ""),
        },
        items: orderItems,
        amount: parsed.data.amount,
        tracking: normalizeTracking(data.tracking),
      }));
      return { ok: true, charge: { transactionId: parsed.data.transaction_id, payload, expiresAt: parsed.data.expires_at, amount: parsed.data.amount } };
    } catch (error) {
      if (selectedGateway === "duttyfy") {
        const { DuttyfyResponseError } = await import("@/lib/duttyfy.server");
        if (error instanceof DuttyfyResponseError) {
          if (error.status >= 400 && error.status < 500) await rateLimit.releasePixAttempt(attempt.chargeId);
          return { ok: false, error: error.status === 401 ? "A credencial Duttyfy precisa ser atualizada pelo responsável da loja." : "Não foi possível gerar o Pix na Duttyfy. Verifique sua conta antes de tentar novamente." };
        }
        return { ok: false, error: error instanceof Error ? error.message : "A cobrança não pôde ser concluída. Verifique sua conta antes de gerar outro Pix." };
      }
      if (providerCreatedNothing(error)) await rateLimit.releasePixAttempt(attempt.chargeId);
      if (error instanceof PagapResponseError) return { ok: false, error: providerMessage(error) };
      console.error("Pagap charge creation did not complete:", error instanceof Error ? error.message : "unknown error");
      return { ok: false, error: "A Pagap não respondeu. Como cada tentativa pode criar uma cobrança, verifique sua conta Pagap antes de tentar novamente." };
    }
  });

export const getFreightPixPaymentStatus = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => transactionIdSchema.parse(input))
  .handler(async ({ data }): Promise<PixStatusResult> => {
    setResponseHeader("Cache-Control", "no-store");
    try {
      const { duttyfyChargeStatus } = await import("@/lib/payment-gateway.server");
      const result = await duttyfyChargeStatus(data.transactionId, "freight");
      if (result) return result;
    } catch { return { ok: false, error: "Falha temporária ao consultar o pagamento." }; }
    const gatewayKey = process.env["LOVABLE_API_KEY"];
    const connectionKey = process.env["UDC_PAGAP_API_KEY"];
    if (!gatewayKey || !connectionKey) return { ok: false, error: "O serviço de pagamento não está configurado." };
    try {
      const raw = await callPagap(`/get-transaction-status?transaction_id=${encodeURIComponent(data.transactionId)}`, gatewayKey, connectionKey, {
        method: "GET",
        signal: AbortSignal.timeout(15_000),
      });
      const parsed = pagapStatusSchema.safeParse(raw);
      if (!parsed.success || parsed.data.transaction_id !== data.transactionId) {
        return { ok: false, error: "Não foi possível confirmar o status desta cobrança." };
      }
      if (parsed.data.status === "paid") await releaseLimitAfterPayment(data.transactionId, parsed.data.paid_at ?? null);
      return { ok: true, status: parsed.data.status, amount: parsed.data.amount, paidAt: parsed.data.paid_at ?? null };
    } catch (error) {
      if (error instanceof PagapResponseError) return { ok: false, error: providerMessage(error) };
      return { ok: false, error: "Falha temporária ao consultar o pagamento." };
    }
  });

export const getPixPaymentStatus = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => transactionIdSchema.parse(input))
  .handler(async ({ data }): Promise<PixStatusResult> => {
    setResponseHeader("Cache-Control", "no-store");
    try {
      const { duttyfyChargeStatus } = await import("@/lib/payment-gateway.server");
      const result = await duttyfyChargeStatus(data.transactionId, "order");
      if (result) return result;
    } catch { return { ok: false, error: "Falha temporária ao consultar o pagamento." }; }
    const gatewayKey = process.env["LOVABLE_API_KEY"];
    const connectionKey = process.env["UDC_PAGAP_API_KEY"];
    if (!gatewayKey || !connectionKey) return { ok: false, error: "O serviço de pagamento não está configurado." };
    try {
      const raw = await callPagap(`/get-transaction-status?transaction_id=${encodeURIComponent(data.transactionId)}`, gatewayKey, connectionKey, {
        method: "GET",
        signal: AbortSignal.timeout(15_000),
      });
      const parsed = pagapStatusSchema.safeParse(raw);
      if (!parsed.success || parsed.data.transaction_id !== data.transactionId) return { ok: false, error: "Não foi possível confirmar o status desta cobrança." };
      if (parsed.data.status === "paid") {
        await releaseLimitAfterPayment(data.transactionId, parsed.data.paid_at ?? null);
        await reportUtmifyPaid(data.transactionId, parsed.data.paid_at ?? null, parsed.data.amount);
      }
      return { ok: true, status: parsed.data.status, amount: parsed.data.amount, paidAt: parsed.data.paid_at ?? null };
    } catch (error) {
      if (error instanceof PagapResponseError) return { ok: false, error: providerMessage(error) };
      return { ok: false, error: "Falha temporária ao consultar o pagamento." };
    }
  });
