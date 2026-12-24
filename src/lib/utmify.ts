import { z } from "zod";
import type { PixOrderItem } from "@/lib/pix-payment";

/** UTM keys UTMify reads; values come from the visitor's landing URL. */
export const TRACKING_KEYS = ["src", "sck", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "utm_id", "fbclid", "gclid", "ttclid"] as const;
export type TrackingKey = (typeof TRACKING_KEYS)[number];
export type TrackingParameters = Record<TrackingKey, string | null>;

export const trackingSchema = z
  .object(Object.fromEntries(TRACKING_KEYS.map((k) => [k, z.string().max(500).nullable().optional()])) as Record<TrackingKey, z.ZodOptional<z.ZodNullable<z.ZodString>>>)
  .optional();

export function normalizeTracking(input: Partial<Record<TrackingKey, string | null | undefined>> | undefined): TrackingParameters {
  const out = {} as TrackingParameters;
  for (const key of TRACKING_KEYS) {
    const value = input?.[key]?.trim();
    out[key] = value ? value : null;
  }
  return out;
}

/** Reads UTMs from a query string; empty keys are left out so older values are kept. */
export function trackingFromSearch(search: string): Partial<TrackingParameters> {
  const params = new URLSearchParams(search);
  const found: Partial<TrackingParameters> = {};
  for (const [name, rawValue] of params.entries()) {
    const normalizedName = name.toLowerCase();
    if (!TRACKING_KEYS.includes(normalizedName as TrackingKey)) continue;
    const key = normalizedName as TrackingKey;
    const value = rawValue.trim();
    if (value && !found[key]) found[key] = value.slice(0, 500);
  }
  return found;
}

/** UTMify expects "YYYY-MM-DD HH:MM:SS" in UTC. */
export function utmifyDate(date: Date): string {
  return date.toISOString().replace("T", " ").slice(0, 19);
}

export type UtmifyStatus = "waiting_payment" | "paid" | "refused" | "refunded" | "chargedback";

export interface UtmifyCustomer { name: string; email: string; phone: string; document: string }

export function buildUtmifyOrder(args: {
  orderId: string;
  status: UtmifyStatus;
  createdAt: string;
  approvedDate: string | null;
  customer: UtmifyCustomer;
  items: PixOrderItem[];
  amount: number;
  tracking: TrackingParameters;
}): Record<string, unknown> {
  const total = Math.round(args.amount * 100);
  return {
    orderId: args.orderId,
    platform: "LovableCheckout",
    paymentMethod: "pix",
    status: args.status,
    createdAt: args.createdAt,
    approvedDate: args.approvedDate,
    refundedAt: null,
    customer: { ...args.customer, country: "BR" },
    products: args.items.map((item, index) => ({
      id: item.id ?? `item-${index + 1}`,
      name: item.name,
      planId: null,
      planName: null,
      quantity: item.quantity,
      priceInCents: Math.round(item.price * 100),
    })),
    trackingParameters: args.tracking,
    commission: { totalPriceInCents: total, gatewayFeeInCents: 0, userCommissionInCents: total, currency: "BRL" },
    isTest: false,
  };
}
