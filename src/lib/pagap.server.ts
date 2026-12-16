import { pagapStatusSchema } from "@/lib/pix-payment";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/udc_pagap";

/** Confirms a webhook transaction against Pagap's authenticated status API. */
export async function verifyPagapTransaction(transactionId: string) {
  const gatewayKey = process.env["LOVABLE_API_KEY"];
  const connectionKey = process.env["UDC_PAGAP_API_KEY"];

  if (!gatewayKey || !connectionKey) {
    throw new Error("Pagap credentials are not configured.");
  }

  const response = await fetch(
    `${GATEWAY_URL}/get-transaction-status?transaction_id=${encodeURIComponent(transactionId)}`,
    {
      method: "GET",
      redirect: "manual",
      headers: {
        Authorization: `Bearer ${gatewayKey}`,
        "X-Connection-Api-Key": connectionKey,
      },
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!response.ok) {
    throw new Error(`Pagap status verification failed [${response.status}].`);
  }

  const parsed = pagapStatusSchema.safeParse(await response.json());
  if (!parsed.success || parsed.data.transaction_id !== transactionId) {
    throw new Error("Pagap returned an invalid transaction status.");
  }

  return parsed.data;
}