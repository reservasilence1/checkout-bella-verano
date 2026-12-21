import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  row: null as null | { gateway: string; checkout_key: string; amount_cents: number; status: string; paid_at: null; expires_at: string },
  getStatus: vi.fn(), confirm: vi.fn(), report: vi.fn(), update: vi.fn(), upsert: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => ({
  select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.row, error: null }) }) }),
  update: (value: unknown) => { mocks.update(value); return { eq: () => ({ eq: async () => ({ error: null }) }) }; },
  upsert: mocks.upsert,
}) } }));
vi.mock("@/lib/duttyfy.server", () => ({ getDuttyfyStatus: mocks.getStatus }));
vi.mock("@/lib/pix-rate-limit.server", () => ({ confirmPixChargePaid: mocks.confirm }));
vi.mock("@/lib/utmify.server", () => ({ reportUtmifyPaidOrder: mocks.report }));
import { duttyfyChargeStatus, saveGatewayCharge } from "@/lib/payment-gateway.server";
const id = "e674f6ae-d2ff-41e3-94b7-5b2bdc1d6276";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.row = { gateway: "duttyfy", checkout_key: "order", amount_cents: 6790, status: "pending", paid_at: null, expires_at: "2099-01-01T00:00:00Z" };
  mocks.getStatus.mockResolvedValue({ status: "pending", paidAt: null });
  mocks.upsert.mockResolvedValue({ error: null });
});
describe("Permanent payment gateway registry", () => {
  it("consults the registered Duttyfy provider without reading the current selection", async () => {
    expect(await duttyfyChargeStatus(id, "order")).toEqual({ ok: true, status: "pending", amount: 67.9, paidAt: null });
    expect(mocks.getStatus).toHaveBeenCalledWith(id);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
  it("keeps legacy Pagap transactions on the existing provider path", async () => {
    mocks.row = null;
    expect(await duttyfyChargeStatus("txn_existing", "order")).toBeNull();
    expect(mocks.getStatus).not.toHaveBeenCalled();
  });
  it("does not call Duttyfy for an unregistered UUID or a charge from another page", async () => {
    mocks.row = null;
    expect(await duttyfyChargeStatus(id, "order")).toEqual({ ok: false, error: "Cobrança não encontrada." });
    mocks.row = { gateway: "duttyfy", checkout_key: "freight", amount_cents: 1782, status: "pending", paid_at: null, expires_at: "2099-01-01T00:00:00Z" };
    expect((await duttyfyChargeStatus(id, "order"))?.ok).toBe(false);
    expect(mocks.getStatus).not.toHaveBeenCalled();
  });
  it("records paid and releases limits only after provider confirmation", async () => {
    mocks.getStatus.mockResolvedValue({ status: "paid", paidAt: "2026-12-21T12:00:00Z" });
    expect((await duttyfyChargeStatus(id, "order"))?.ok).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ status: "paid", paid_at: "2026-12-21T12:00:00Z" }));
    expect(mocks.confirm).toHaveBeenCalledWith(id, "2026-12-21T12:00:00Z");
    expect(mocks.report).toHaveBeenCalledWith(id, "2026-12-21T12:00:00Z", 67.9);
  });
  it("persists provider and cents before returning a usable charge", async () => {
    await saveGatewayCharge({ transactionId: id, payload: "00020101021226820014br.gov.bcb.pix520400005303986", expiresAt: "2099-01-01T00:00:00Z", amount: 67.9 }, "duttyfy", "order");
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ gateway: "duttyfy", checkout_key: "order", amount_cents: 6790, transaction_id: id }), { onConflict: "transaction_id", ignoreDuplicates: true });
  });
  it("does not return success when charge persistence fails", async () => {
    mocks.upsert.mockResolvedValue({ error: { message: "temporary storage failure" } });
    await expect(saveGatewayCharge({ transactionId: id, payload: "00020101021226820014br.gov.bcb.pix520400005303986", expiresAt: "2099-01-01T00:00:00Z", amount: 67.9 }, "duttyfy", "order")).rejects.toThrow("não pôde ser registrada");
    expect(mocks.upsert).toHaveBeenCalledTimes(2);
  });
});
