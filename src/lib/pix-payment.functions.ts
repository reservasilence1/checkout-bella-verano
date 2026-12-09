import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import {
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

export const createPixPayment = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => pixPaymentInputSchema.parse(input))
  .handler(async ({ data }): Promise<PixChargeResult> => {
    setResponseHeader("Cache-Control", "no-store");
    const gatewayKey = process.env["LOVABLE_API_KEY"];
    const connectionKey = process.env["UDC_PAGAP_API_KEY"];
    if (!gatewayKey || !connectionKey) return { ok: false, error: "O serviço de pagamento não está configurado." };
    let expectedAmount: number;
    try {
      expectedAmount = calculatePixOrder(data).amount;
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Não foi possível calcular o pedido." };
    }
    try {
      // No automatic retry: Pagap creates a new charge for every POST.
      const raw = await callPagap("/create-pix-payment", gatewayKey, connectionKey, {
        method: "POST",
        body: JSON.stringify(providerChargeBody(data, STORE_URL)),
        signal: AbortSignal.timeout(65_000),
      });
      const parsed = pagapChargeSchema.safeParse(raw);
      if (!parsed.success) return { ok: false, error: "A resposta do pagamento está incompleta. Não tente novamente antes de verificar sua conta Pagap." };
      const payload = parsed.data.pix_copy_paste ?? parsed.data.pix_qrcode ?? "";
      if (!isPayablePixPayload(payload)) return { ok: false, error: "A Pagap não retornou um código Pix válido." };
      if (Math.abs(parsed.data.amount - expectedAmount) > 0.001) {
        console.error(`Pagap amount mismatch for ${parsed.data.transaction_id}.`);
        return { ok: false, error: "O valor retornado pelo pagamento não confere com o carrinho." };
      }
      return { ok: true, charge: { transactionId: parsed.data.transaction_id, payload, expiresAt: parsed.data.expires_at, amount: parsed.data.amount } };
    } catch (error) {
      if (error instanceof PagapResponseError) return { ok: false, error: providerMessage(error) };
      console.error("Pagap charge creation did not complete:", error instanceof Error ? error.message : "unknown error");
      return { ok: false, error: "A Pagap não respondeu. Como cada tentativa pode criar uma cobrança, verifique sua conta Pagap antes de tentar novamente." };
    }
  });

export const getPixPaymentStatus = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => transactionIdSchema.parse(input))
  .handler(async ({ data }): Promise<PixStatusResult> => {
    setResponseHeader("Cache-Control", "no-store");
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
      return { ok: true, status: parsed.data.status, amount: parsed.data.amount, paidAt: parsed.data.paid_at ?? null };
    } catch (error) {
      if (error instanceof PagapResponseError) return { ok: false, error: providerMessage(error) };
      return { ok: false, error: "Falha temporária ao consultar o pagamento." };
    }
  });
