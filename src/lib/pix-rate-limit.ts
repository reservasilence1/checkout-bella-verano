import { z } from "zod";

/** Pix charges one IP (or one returning visitor) may create before a payment is confirmed. */
export const PIX_RATE_LIMIT = 3;
export const PIX_RATE_LIMIT_TITLE = "Limite de gerações PIX atingido";
export const PIX_RATE_LIMIT_MESSAGE =
  "Você atingiu o limite de 3 tentativas de geração de PIX. Para continuar, é necessário aguardar a liberação do seu limite.";
export const PIX_RATE_LIMIT_QUERY_KEY = ["pix-rate-limit"] as const;

/** What the checkout needs to know to block the button before any charge is attempted. */
export interface PixRateLimitState { limit: number; used: number; blocked: boolean }
export type PixChargeKind = "order" | "freight";

export const reserveResultSchema = z.object({
  allowed: z.boolean(),
  used: z.number().int().min(0),
  limit: z.number().int().positive(),
  charge_id: z.string().uuid().optional(),
});

const VISITOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isVisitorId = (value: unknown): value is string => typeof value === "string" && VISITOR_ID.test(value);

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * Returns a canonical address, or null when the value is not an IP.
 * IPv6 keeps only its /64 network, because one connection rotates through many addresses in it.
 */
export function normalizeIp(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!value || value.length > 45) return null;
  const v4 = IPV4.exec(value.startsWith("::ffff:") ? value.slice(7) : value);
  if (v4) return v4.slice(1).every((part) => Number(part) <= 255) ? v4.slice(1).map(Number).join(".") : null;
  if (!/^[0-9a-f:]+$/.test(value) || !value.includes(":")) return null;
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const head = (halves[0] ?? "").split(":").filter(Boolean);
  const tail = (halves[1] ?? "").split(":").filter(Boolean);
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array.from({ length: halves.length === 2 ? missing : 0 }, () => "0"), ...tail];
  if (groups.some((group) => group.length > 4)) return null;
  return `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * Picks the visitor IP from headers the hosting sets itself. `cf-connecting-ip` cannot be forged
 * by the visitor; the forwarded-for chain is only a fallback for environments without it.
 */
export function clientIpFromHeaders(header: (name: string) => string | null | undefined): string | null {
  const direct = normalizeIp(header("cf-connecting-ip")) ?? normalizeIp(header("x-real-ip"));
  if (direct) return direct;
  const forwarded = (header("x-forwarded-for") ?? "").split(",")[0];
  return normalizeIp(forwarded);
}

/** Keyed hash so the database never stores a raw IP or visitor identifier. */
export async function hmacHex(secret: string, value: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
