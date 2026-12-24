import { z } from "zod";
import { KITS, SHOP, SHIPPING, couponDiscount, externalProductById, validCpf } from "@/lib/storefront-data";
import { normalizeTracking, trackingSchema } from "@/lib/utmify";

export const FREIGHT_ADJUSTMENT_AMOUNT = 17.82;
const transactionId = z.string().max(50).refine((value) => /^txn_[A-Za-z0-9-]+$/.test(value) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value), "Transação inválida");
const phoneIsValid = (value: string): boolean => {
  const valueDigits = value.replace(/\D/g, "");
  return /^\d{10,11}$/.test(valueDigits) || (/^55\d{10,11}$/.test(valueDigits));
};

export const pixPaymentInputSchema = z.object({
  customerName: z.string().trim().min(3).max(100),
  customerDocument: z.string().refine(validCpf, "CPF inválido"),
  customerEmail: z.string().trim().email().max(254),
  customerPhone: z.string().refine(phoneIsValid, "Telefone inválido"),
  postalCode: z.string().refine((value) => /^\d{8}$/.test(value.replace(/\D/g, "")), "CEP inválido"),
  address: z.string().trim().min(1).max(200),
  addressNumber: z.string().trim().min(1).max(20),
  complement: z.string().trim().max(100),
  neighborhood: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/).transform((value) => value.toUpperCase()),
  includeKit: z.boolean(),
  kitId: z.string(),
  kitQuantity: z.number().int().min(1).max(100),
  extras: z.array(z.object({ id: z.string(), quantity: z.number().int().min(1).max(100), size: z.enum(["P", "M", "G", "GG"]).optional() })).max(30),
  orderItems: z.array(z.object({
    produto_id: z.number().int().positive(),
    tamanho: z.string().trim().min(1).max(20),
    quantidade: z.number().int().min(1).max(20),
  })).max(30).default([]),
  helmetItems: z.array(z.object({
    produto_id: z.number().int().positive(),
    modelo: z.string().trim().min(1).max(120),
    tamanho: z.string().trim().min(1).max(20),
    quantidade: z.number().int().min(1).max(100),
  })).max(30).default([]),
  bumpSelected: z.boolean(),
  coupon: z.string().trim().max(20),
  shippingId: z.string(),
  tracking: trackingSchema,
  rawQuery: z.string().max(32768).optional(),
});

export type PixPaymentInput = z.infer<typeof pixPaymentInputSchema>;

const submissionFields = {
  customerName: "name",
  customerDocument: "cpf",
  customerEmail: "email",
  customerPhone: "phone",
  postalCode: "cep",
  address: "street",
  addressNumber: "number",
  complement: "complement",
  neighborhood: "neighborhood",
  city: "city",
  state: "state",
} as const;

const submissionMessages: Record<keyof typeof submissionFields, string> = {
  customerName: "Informe seu nome completo.",
  customerDocument: "CPF inválido. Verifique os números digitados.",
  customerEmail: "Informe um e-mail válido.",
  customerPhone: "Telefone inválido. Confira o DDD e o número.",
  postalCode: "CEP deve ter 8 dígitos.",
  address: "Informe o endereço.",
  addressNumber: "Informe o número do endereço.",
  complement: "O complemento deve ter no máximo 100 caracteres.",
  neighborhood: "Informe o bairro.",
  city: "Informe a cidade.",
  state: "Informe o estado com 2 letras.",
};

export type PixSubmissionValidation =
  | { success: true; data: PixPaymentInput }
  | { success: false; errors: Record<string, string> };

/** Applies the server rules before submit so shoppers see the actual field to fix. */
export function validatePixSubmission(input: unknown): PixSubmissionValidation {
  const parsed = pixPaymentInputSchema.safeParse(input);
  if (parsed.success) return { success: true, data: parsed.data };
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0];
    if (typeof key !== "string") continue;
    const field = submissionFields[key as keyof typeof submissionFields];
    if (field && !errors[field]) errors[field] = submissionMessages[key as keyof typeof submissionFields];
    else if (!field && !errors["form"]) errors["form"] = "Revise os produtos e a entrega antes de gerar o Pix.";
  }
  return { success: false, errors };
}

export type PixPaymentStatus = "pending" | "paid" | "expired" | "refunded";
export const pixChargeSchema = z.object({
  transactionId,
  payload: z.string().refine(isPayablePixPayload, "Código Pix inválido"),
  expiresAt: z.string().refine((value) => Number.isFinite(Date.parse(value))),
  amount: z.number().positive(),
});
export type PixCharge = z.infer<typeof pixChargeSchema>;
export interface PixChargeSuccess { ok: true; charge: PixCharge }
export interface PixOperationFailure { ok: false; error: string; code?: "rate_limited" }
export type PixChargeResult = PixChargeSuccess | PixOperationFailure;
export interface PixStatusSuccess { ok: true; status: PixPaymentStatus; amount: number; paidAt: string | null }
export type PixStatusResult = PixStatusSuccess | PixOperationFailure;
export interface PixOrderItem { id?: string; name: string; quantity: number; price: number }
export interface PixOrderCalculation { amount: number; items: PixOrderItem[] }

/** Prices are always resolved from the catalog, never accepted from the browser. */
export function calculatePixOrder(input: PixPaymentInput): PixOrderCalculation {
  const kit = KITS.find((item) => item.id === input.kitId);
  const shipping = SHIPPING.find((item) => item.id === input.shippingId);
  if (!kit) throw new Error("Produto indisponível.");
  if(input.helmetItems.length||input.bumpSelected) throw new Error("Os produtos anteriores não estão mais disponíveis.");
  if(input.orderItems.length&&input.includeKit) throw new Error("O produto principal deve ser enviado apenas uma vez.");
  if (!shipping) throw new Error("Entrega indisponível.");
  const seen = new Set<string>();
  const items: PixOrderItem[] = [];
  let subtotal = 0;
  for (const requested of input.orderItems) {
    const product = externalProductById(requested.produto_id);
    if (!product) throw new Error("Produto não cadastrado.");
    if (!product.tamanhos.includes(requested.tamanho)) throw new Error("Tamanho inválido para o produto.");
    items.push({ id: String(product.produto_id), name: requested.tamanho === "Único" ? product.modelo : `${product.modelo} — Tamanho ${requested.tamanho}`, quantity: requested.quantidade, price: product.price });
    subtotal += product.price * requested.quantidade;
  }
  if (input.includeKit) {
    if(kit.price<=0) throw new Error("O preço do produto ainda não foi configurado.");
    items.push({ id: kit.id === "kit1" ? "4000" : "4001", name: `${kit.title} — ${kit.subtitle}`, quantity: input.kitQuantity, price: kit.price });
    subtotal += kit.price * input.kitQuantity;
  }
  for (const requested of input.extras) {
    if (seen.has(requested.id)) throw new Error("Produto adicional repetido.");
    seen.add(requested.id);
    const product = SHOP.find((item) => item.id === requested.id);
    if (!product) throw new Error("Produto adicional indisponível.");
    if(product.price<=0) throw new Error("O preço do produto adicional ainda não foi configurado.");
    items.push({ id: product.id, name: `${product.name}${requested.size ? ` — Tamanho ${requested.size}` : ""}`, quantity: requested.quantity, price: product.price });
    subtotal += product.price * requested.quantity;
  }
  if (subtotal <= 0) throw new Error("O carrinho está vazio.");
  if (shipping.price > 0) items.push({ id: `shipping-${shipping.id}`, name: `Frete — ${shipping.name}`, quantity: 1, price: shipping.price });
  const amount = Math.round((Math.max(0, subtotal - couponDiscount(input.coupon, subtotal)) + shipping.price) * 100) / 100;
  if (amount < 1 || amount > 1_000_000) throw new Error("Valor do pedido fora do limite permitido.");
  return { amount, items };
}

export function isPayablePixPayload(payload: string): boolean {
  return payload.length >= 20 && payload.length <= 4096 && payload.startsWith("000201") && payload.includes("br.gov.bcb.pix");
}

export function providerChargeBody(input: PixPaymentInput, siteUrl: string): Record<string, unknown> {
  const order = calculatePixOrder(input);
  const phoneDigits = input.customerPhone.replace(/\D/g, "");
  return {
    amount: order.amount,
    customer_name: input.customerName,
    customer_document: input.customerDocument.replace(/\D/g, ""),
    customer_email: input.customerEmail,
    customer_phone: phoneDigits.startsWith("55") && phoneDigits.length > 11 ? `+${phoneDigits}` : phoneDigits,
    customer_postal_code: input.postalCode.replace(/\D/g, ""),
    customer_address: input.address,
    customer_address_number: input.addressNumber,
    customer_complement: input.complement,
    customer_neighborhood: input.neighborhood,
    customer_city: input.city,
    customer_state: input.state,
    items: order.items.map(({ name, quantity, price }) => ({ name, quantity, price })),
    tracking_parameters: normalizeTracking(input.tracking),
    site_url: siteUrl,
  };
}

export const pagapChargeSchema = z.object({
  success: z.literal(true),
  transaction_id: transactionId,
  pix_qrcode: z.string().optional(),
  pix_copy_paste: z.string().optional(),
  expires_at: z.string().refine((value) => Number.isFinite(Date.parse(value))),
  amount: z.number().positive(),
});

export const pagapStatusSchema = z.object({
  transaction_id: transactionId,
  status: z.enum(["pending", "paid", "expired", "refunded"]),
  amount: z.number().positive(),
  paid_at: z.string().nullable().optional(),
});

export const transactionIdSchema = z.object({ transactionId });
