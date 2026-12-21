import { isPayablePixPayload, type PixCharge, type PixPaymentStatus } from "./pix-payment";
import { duttyfyChargeSchema, duttyfyStatusSchema } from "./payment-gateways";

export class DuttyfyResponseError extends Error {
  constructor(readonly status: number) { super(`Duttyfy request refused [${status}]`); }
}
function endpoint(): URL {
  const value = process.env["DUTTYFY_PIX_URL_ENCRYPTED"];
  if (!value) throw new Error("O serviço de pagamento não está configurado.");
  const url = new URL(value);
  if (url.protocol !== "https:" || !/^\/api-pix\/[^/]+$/.test(url.pathname) || url.search || url.hash || url.username || url.password) throw new Error("A credencial Duttyfy não está no formato esperado.");
  return url;
}
/** No POST retries until the provider guarantees idempotency; a timeout may still create a charge. */
export async function createDuttyfyCharge(body: ReturnType<typeof import("./payment-gateways").duttyfyChargeBody>): Promise<PixCharge> {
  let response: Response;
  try {
    response = await fetch(endpoint(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(15_000) });
  } catch {
    // Fetch error messages can contain the credential URL. Never log or return them.
    throw new Error("A Duttyfy não respondeu. Verifique no painel da Duttyfy antes de gerar outra cobrança.");
  }
  if (!response.ok) throw new DuttyfyResponseError(response.status);
  let raw: unknown;
  try { raw = await response.json(); } catch { throw new Error("A resposta Duttyfy está incompleta. Verifique sua conta antes de tentar novamente."); }
  const parsed = duttyfyChargeSchema.safeParse(raw);
  if (!parsed.success || !isPayablePixPayload(parsed.data.pixCode)) throw new Error("A Duttyfy não retornou uma cobrança Pix válida. Verifique sua conta antes de tentar novamente.");
  return { transactionId: parsed.data.transactionId, payload: parsed.data.pixCode, amount: body.amount / 100, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() };
}
export async function getDuttyfyStatus(transactionId: string): Promise<{ status: PixPaymentStatus; paidAt: string | null }> {
  const url = endpoint();
  url.searchParams.set("transactionId", transactionId);
  let response: Response;
  try { response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10_000) }); }
  catch { throw new Error("Falha temporária ao consultar o pagamento."); }
  if (!response.ok) throw new DuttyfyResponseError(response.status);
  let raw: unknown;
  try { raw = await response.json(); } catch { throw new Error("Não foi possível confirmar o status desta cobrança."); }
  const parsed = duttyfyStatusSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Não foi possível confirmar o status desta cobrança.");
  return parsed.data.status === "COMPLETED" ? { status: "paid", paidAt: parsed.data.paidAt } : { status: "pending", paidAt: null };
}
