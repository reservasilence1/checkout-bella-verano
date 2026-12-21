import { createHash, timingSafeEqual } from "node:crypto";
import { getRequestHeader, getRequestUrl, setResponseHeader, useSession } from "@tanstack/react-start/server";
import type { GatewayAvailability, GatewaySettings } from "./payment-gateways";

export function passwordMatches(input: string, expected: string): boolean {
  return timingSafeEqual(createHash("sha256").update(input).digest(), createHash("sha256").update(expected).digest());
}
function passwordVersion(): string {
  const password = process.env["GATEWAY_PANEL_PASSWORD"];
  if (!password) throw new Error("A senha do painel não está configurada.");
  return createHash("sha256").update(password).digest("hex");
}
export async function panelSession() {
  setResponseHeader("Cache-Control", "private, no-store");
  const secret = process.env["GATEWAY_PANEL_SESSION_SECRET"];
  if (!secret) throw new Error("O acesso ao painel não está configurado.");
  return useSession<{ version?: string }>({
    password: secret, name: "asx-gateway-panel", maxAge: 60 * 60 * 8,
    cookie: { httpOnly: true, secure: true, sameSite: "none", path: "/" },
  });
}
export async function isPanelUnlocked(): Promise<boolean> {
  const session = await panelSession();
  return session.data.version === passwordVersion();
}
export async function requirePanelAccess(): Promise<void> {
  if (!(await isPanelUnlocked())) throw new Error("Acesso negado. Entre com a senha do painel.");
}
/** Reject browser requests from other origins before any sensitive mutation. */
export function requirePanelOrigin(): void {
  const origin = getRequestHeader("origin");
  if (!origin || origin !== getRequestUrl().origin) throw new Error("Origem da solicitação não autorizada.");
}
export async function unlockPanel(password: string): Promise<boolean> {
  requirePanelOrigin();
  const expected = process.env["GATEWAY_PANEL_PASSWORD"];
  if (!expected || !passwordMatches(password, expected)) return false;
  const session = await panelSession();
  await session.update({ version: passwordVersion() });
  return true;
}
export function gatewayAvailability(): GatewayAvailability {
  return { pagap: Boolean(process.env["LOVABLE_API_KEY"] && process.env["UDC_PAGAP_API_KEY"]), duttyfy: Boolean(process.env["DUTTYFY_PIX_URL_ENCRYPTED"]) };
}
export async function readGatewaySettings(): Promise<GatewaySettings> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.from("payment_gateway_settings").select("checkout_key, gateway");
  if (error) throw new Error("Não foi possível consultar os gateways. Tente novamente.");
  const order = data.find((row) => row.checkout_key === "order")?.gateway;
  const freight = data.find((row) => row.checkout_key === "freight")?.gateway;
  if ((order !== "pagap" && order !== "duttyfy") || (freight !== "pagap" && freight !== "duttyfy")) throw new Error("Configuração de gateways incompleta.");
  return { order, freight };
}
