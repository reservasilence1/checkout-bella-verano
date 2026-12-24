import { Buffer } from 'node:buffer';
import { createHmac, timingSafeEqual } from 'node:crypto';
/** Pagap signs timestamp.rawBody; enforce its documented five-minute replay window. */
export function verifyPagapSignature(raw: string, signature: string | null, timestamp: string | null, secret: string, nowMs = Date.now()): boolean {
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || !signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > 300) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex'), 'hex');
  const provided = Buffer.from(signature.slice(7), 'hex');
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}
