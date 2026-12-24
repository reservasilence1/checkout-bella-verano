import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyPagapSignature } from '@/lib/pagap-webhook-auth.server';
const raw = JSON.stringify({ event: 'paid', data: { transaction_id: 'txn_test' } });
function fixture() {
  const secret = randomBytes(32).toString('hex');
  const now = Date.parse('2026-12-24T18:00:00Z');
  const timestamp = String(now / 1000);
  const signature = `sha256=${createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex')}`;
  return { secret, now, timestamp, signature };
}
describe('Pagap documented webhook signatures', () => {
  it('accepts the legitimate signature over exact raw body and timestamp', () => {
    const f = fixture(); expect(verifyPagapSignature(raw, f.signature, f.timestamp, f.secret, f.now)).toBe(true);
  });
  it('rejects a caller that changes the payment status or reserializes the body', () => {
    const f = fixture(); expect(verifyPagapSignature(raw + ' ', f.signature, f.timestamp, f.secret, f.now)).toBe(false);
  });
  it('rejects replay outside the provider five minute window', () => {
    const f = fixture(); expect(verifyPagapSignature(raw, f.signature, f.timestamp, f.secret, f.now + 301000)).toBe(false);
  });
  it('rejects missing signature and malformed timestamp', () => {
    const f = fixture(); expect(verifyPagapSignature(raw, null, f.timestamp, f.secret, f.now)).toBe(false);
    expect(verifyPagapSignature(raw, f.signature, 'NaN', f.secret, f.now)).toBe(false);
  });
});
