import { getCookie, getRequestHeader, setCookie } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  PIX_RATE_LIMIT,
  clientIpFromHeaders,
  hmacHex,
  isVisitorId,
  reserveResultSchema,
  type PixChargeKind,
  type PixRateLimitState,
} from "@/lib/pix-rate-limit";

const VISITOR_COOKIE = "asx_vid";
const VISITOR_COOKIE_MAX_AGE = 60 * 60 * 24 * 90;

interface RequestIdentity { ipHash: string; visitorHash: string }

export type PixReservation =
  | { allowed: true; chargeId: string | null; used: number }
  | { allowed: false; used: number };

const logFailure = (action: string, error: unknown): void =>
  console.error(`[PIX RATE LIMIT] ${action}:`, error instanceof Error ? error.message : String(error));

/** Identifies the caller from the request itself; nothing the page sends is trusted. */
async function identifyRequest(): Promise<RequestIdentity> {
  const secret = process.env["PIX_RATE_LIMIT_SECRET"];
  if (!secret) throw new Error("PIX_RATE_LIMIT_SECRET is not configured.");

  const cookie = getCookie(VISITOR_COOKIE);
  const visitorId = isVisitorId(cookie) ? cookie : crypto.randomUUID();
  // Renewed on every visit so a returning customer keeps the same identifier.
  setCookie(VISITOR_COOKIE, visitorId, {
    httpOnly: true,
    secure: true,
    sameSite: "none", // the preview runs inside a frame, which drops Lax cookies
    path: "/",
    maxAge: VISITOR_COOKIE_MAX_AGE,
  });

  const ip = clientIpFromHeaders((name) => getRequestHeader(name));
  if (!ip) console.warn("[PIX RATE LIMIT] No client IP on the request; limiting by visitor only.");
  return {
    // Without an IP the key is tied to the visitor, so strangers never share one counter.
    ipHash: await hmacHex(secret, ip ? `ip:${ip}` : `ip-unknown:${visitorId}`),
    visitorHash: await hmacHex(secret, `visitor:${visitorId}`),
  };
}

/** Current usage for this caller, shown by the checkout before any charge is attempted. */
export async function readPixRateLimit(): Promise<PixRateLimitState> {
  try {
    const identity = await identifyRequest();
    const { data, error } = await supabaseAdmin
      .from("pix_rate_limits")
      .select("generated_count")
      .in("key_hash", [identity.ipHash, identity.visitorHash]);
    if (error) throw new Error(error.message);
    const used = Math.max(0, ...(data ?? []).map((row) => row.generated_count));
    return { limit: PIX_RATE_LIMIT, used, blocked: used >= PIX_RATE_LIMIT };
  } catch (error) {
    logFailure("Could not read the limit", error);
    return { limit: PIX_RATE_LIMIT, used: 0, blocked: false };
  }
}

/**
 * Atomically takes one attempt. If the limiter itself is unavailable the sale goes through
 * unrecorded: a storage outage must not stop the checkout.
 */
export async function reservePixAttempt(kind: PixChargeKind): Promise<PixReservation> {
  try {
    const identity = await identifyRequest();
    const { data, error } = await supabaseAdmin.rpc("pix_rate_limit_reserve", {
      p_ip_hash: identity.ipHash,
      p_visitor_hash: identity.visitorHash,
      p_kind: kind,
      p_limit: PIX_RATE_LIMIT,
    });
    if (error) throw new Error(error.message);
    const result = reserveResultSchema.parse(data);
    if (!result.allowed) return { allowed: false, used: result.used };
    return { allowed: true, chargeId: result.charge_id ?? null, used: result.used };
  } catch (error) {
    logFailure("Could not reserve an attempt", error);
    return { allowed: true, chargeId: null, used: 0 };
  }
}

/** Gives the attempt back when the provider refused the request, so no charge exists. */
export async function releasePixAttempt(chargeId: string | null): Promise<void> {
  if (!chargeId) return;
  try {
    const { error } = await supabaseAdmin.rpc("pix_rate_limit_release", { p_charge_id: chargeId });
    if (error) throw new Error(error.message);
  } catch (error) {
    logFailure("Could not release an attempt", error);
  }
}

/** Links the reserved attempt to the charge the provider created. */
export async function attachPixCharge(chargeId: string | null, transactionId: string): Promise<void> {
  if (!chargeId) return;
  // Without this link a later payment cannot free the limit, so one transient failure is retried.
  for (const attempt of [1, 2]) {
    try {
      const { error } = await supabaseAdmin
        .from("pix_rate_limit_charges")
        .update({ transaction_id: transactionId, status: "pending", updated_at: new Date().toISOString() })
        .eq("id", chargeId)
        .eq("status", "reserved");
      if (error) throw new Error(error.message);
      return;
    } catch (error) {
      logFailure(`Could not record charge ${transactionId} (attempt ${attempt})`, error);
    }
  }
}

/** True while a tracked charge still waits for its paid confirmation to be recorded. */
export async function isPixChargePending(transactionId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("pix_rate_limit_charges")
    .select("status")
    .eq("transaction_id", transactionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.status === "pending";
}

/** True when this transaction was created through the checkout's limiter. */
export async function isTrackedPixCharge(transactionId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("pix_rate_limit_charges")
    .select("id")
    .eq("transaction_id", transactionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data !== null;
}

/**
 * Call only after the provider confirmed `paid`. Resets the counters once per charge;
 * repeated notifications return false and change nothing.
 */
export async function confirmPixChargePaid(transactionId: string, paidAt: string | null): Promise<boolean> {
  try {
    const validPaidAt = paidAt && Number.isFinite(Date.parse(paidAt)) ? new Date(paidAt).toISOString() : new Date().toISOString();
    const { data, error } = await supabaseAdmin.rpc("pix_rate_limit_confirm_paid", {
      p_transaction_id: transactionId,
      p_paid_at: validPaidAt,
    });
    if (error) throw new Error(error.message);
    return data === true;
  } catch (error) {
    logFailure("Could not reset the limit after payment", error);
    return false;
  }
}
