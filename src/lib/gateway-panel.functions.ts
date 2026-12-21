import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { gatewaySelectionSchema, selectGateway, type GatewayPanelState } from "./payment-gateways";

export const getGatewayPanel = createServerFn({ method: "GET" }).handler(async (): Promise<GatewayPanelState> => {
  const helper = await import("./gateway-panel.server");
  const configured = Boolean(process.env["GATEWAY_PANEL_PASSWORD"] && process.env["GATEWAY_PANEL_SESSION_SECRET"]);
  if (!configured || !(await helper.isPanelUnlocked())) return { unlocked: false, configured };
  return { unlocked: true, settings: await helper.readGatewaySettings(), availability: helper.gatewayAvailability() };
});
export const loginGatewayPanel = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ password: z.string().min(1).max(256) }).parse(input))
  .handler(async ({ data }) => {
    const helper = await import("./gateway-panel.server");
    return { ok: await helper.unlockPanel(data.password) };
  });
export const logoutGatewayPanel = createServerFn({ method: "POST" }).handler(async () => {
  const helper = await import("./gateway-panel.server");
  helper.requirePanelOrigin();
  await helper.requirePanelAccess();
  const session = await helper.panelSession();
  await session.clear();
  return { ok: true };
});
export const activatePaymentGateway = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => gatewaySelectionSchema.parse(input))
  .handler(async ({ data }) => {
    const helper = await import("./gateway-panel.server");
    helper.requirePanelOrigin();
    await helper.requirePanelAccess();
    selectGateway(await helper.readGatewaySettings(), data.checkout, data.gateway, helper.gatewayAvailability());
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin.from("payment_gateway_settings")
      .update({ gateway: data.gateway, updated_at: new Date().toISOString() }).eq("checkout_key", data.checkout).select("checkout_key").single();
    if (error || !row) throw new Error("Não foi possível ativar o gateway. A escolha anterior foi mantida.");
    return { ok: true };
  });
