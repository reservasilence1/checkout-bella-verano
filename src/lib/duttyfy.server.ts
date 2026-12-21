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
/** Reads the provider's refusal text for the server log, bounded and without the credential. */
async function refusalMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    const message = typeof body === "object" && body !== null ? (body as Record<string, unknown>)["message"] : undefined;
    return typeof message === "string" ? message.slice(0, 200) : "sem mensagem";
  } catch { return "sem mensagem"; }
}
/**
 * The hosting runtime rejects fetch({ redirect: "error" }) before any request leaves, so redirects are
 * handled manually: a 3xx is not ok and is refused like any other unexpected status.
 */
/** No POST retries until the provider guarantees idempotency; a timeout may still create a charge. */
export async function createDuttyfyCharge(body: ReturnType<typeof import("./payment-gateways").duttyfyChargeBody>): Promise<PixCharge> {
  let response: Response;
  try {
    response = await fetch(endpoint(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    // Fetch error messages can contain the credential URL. Never log or return them; the error name is safe.
    console.error(`Duttyfy charge request failed: ${error instanceof Error ? error.name : "unknown"}`);
    throw new Error("A Duttyfy não respondeu. Verifique no painel da Duttyfy antes de gerar outra cobrança.");
  }
  if (!response.ok) {
    // Log only the provider's own message; the URL is a credential and never reaches the log.
    console.error(`Duttyfy charge refused [${response.status}]: ${await refusalMessage(response)}`);
    throw new DuttyfyResponseError(response.status);
  }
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
  try { response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) }); }
  catch { throw new Error("Falha temporária ao consultar o pagamento."); }
  if (!response.ok) throw new DuttyfyResponseError(response.status);
  let raw: unknown;
  try { raw = await response.json(); } catch { throw new Error("Não foi possível confirmar o status desta cobrança."); }
  const parsed = duttyfyStatusSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Não foi possível confirmar o status desta cobrança.");
  return parsed.data.status === "COMPLETED" ? { status: "paid", paidAt: parsed.data.paidAt } : { status: "pending", paidAt: null };
}
