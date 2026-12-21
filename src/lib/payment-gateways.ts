import { z } from "zod";

export const gatewaySchema = z.enum(["pagap", "duttyfy"]);
export const checkoutKeySchema = z.enum(["order", "freight"]);
export const gatewaySelectionSchema = z.object({ checkout: checkoutKeySchema, gateway: gatewaySchema });
export type PaymentGateway = z.infer<typeof gatewaySchema>;
export type CheckoutKey = z.infer<typeof checkoutKeySchema>;
export interface GatewaySettings { order: PaymentGateway; freight: PaymentGateway }
export interface GatewayAvailability { pagap: boolean; duttyfy: boolean }
export type GatewayPanelState =
  | { unlocked: false; configured: boolean }
  | { unlocked: true; settings: GatewaySettings; availability: GatewayAvailability };

export function selectGateway(settings: GatewaySettings, checkout: CheckoutKey, gateway: PaymentGateway, availability: GatewayAvailability): GatewaySettings {
  if (!availability[gateway]) throw new Error("Este gateway não está configurado. Cadastre a credencial antes de ativar.");
  return { ...settings, [checkout]: gateway };
}

export const duttyfyChargeSchema = z.object({
  transactionId: z.uuid(),
  pixCode: z.string().min(20).max(4096),
  status: z.literal("PENDING"),
});
export const duttyfyStatusSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("PENDING") }),
  z.object({ status: z.literal("COMPLETED"), paidAt: z.iso.datetime({ offset: true }) }),
]);

export interface DuttyfyCustomer { customerName: string; customerDocument: string; customerEmail: string; customerPhone: string }
/** Cents and catalog prices come from the server. Never accept amounts from the visitor. */
export function duttyfyChargeBody(customer: DuttyfyCustomer, amount: number, title: string, rawQuery: string) {
  const cents = Math.round(amount * 100);
  if (!Number.isSafeInteger(cents) || cents < 100) throw new Error("Valor inválido para gerar o Pix.");
  let phone = customer.customerPhone.replace(/\D/g, "");
  if (phone.startsWith("55") && phone.length > 11) phone = phone.slice(2);
  if (!/^\d{10,11}$/.test(phone)) throw new Error("Telefone inválido. Confira o DDD e o número.");
  return {
    amount: cents,
    customer: { name: customer.customerName, document: customer.customerDocument.replace(/\D/g, ""), email: customer.customerEmail, phone },
    item: { title, price: cents, quantity: 1 },
    paymentMethod: "PIX" as const,
    utm: rawQuery.replace(/^\?/, ""),
  };
}
