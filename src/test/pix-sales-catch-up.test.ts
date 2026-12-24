import { describe, expect, it, vi } from "vitest";
import { chunkTransactionIds, reconcileOrders, type CatchUpDeps } from "@/lib/pix-sales-catch-up.server";

function deps(states: Record<string, { paid: boolean } | Error>, reportOk = true): CatchUpDeps {
  return {
    readPayment: vi.fn(async (id: string) => {
      const state = states[id];
      if (!state || state instanceof Error) throw state ?? new Error("unknown");
      return { paid: state.paid, paidAt: state.paid ? "2026-12-24T16:19:44.847+00:00" : null, amount: 98.92 };
    }),
    confirmPaid: vi.fn(async () => true),
    reportPaid: vi.fn(async () => reportOk),
  };
}

describe("Pix sales catch-up", () => {
  it("reports a sale paid after the buyer left the page, and only that one", async () => {
    const d = deps({ txn_paid: { paid: true }, txn_pending: { paid: false } });
    const result = await reconcileOrders(["txn_paid", "txn_pending"], d);
    expect(result).toEqual({ checked: 2, reported: 1, failed: 0 });
    expect(d.reportPaid).toHaveBeenCalledTimes(1);
    expect(d.reportPaid).toHaveBeenCalledWith("txn_paid", "2026-12-24T16:19:44.847+00:00", 98.92);
    expect(d.confirmPaid).toHaveBeenCalledTimes(1);
  });

  it("keeps checking the other orders when one provider lookup fails", async () => {
    const d = deps({ txn_broken: new Error("timeout"), txn_paid: { paid: true } });
    const result = await reconcileOrders(["txn_broken", "txn_paid"], d);
    expect(result).toEqual({ checked: 2, reported: 1, failed: 1 });
  });

  it("counts a sale UTMify refused as failed so the next run tries again", async () => {
    const result = await reconcileOrders(["txn_paid"], deps({ txn_paid: { paid: true } }, false));
    expect(result).toEqual({ checked: 1, reported: 0, failed: 1 });
  });

  it("splits orders into numbered groups", () => {
    expect(chunkTransactionIds(["a", "b", "c"], 2)).toEqual([
      { id: "1", transactionIds: ["a", "b"] },
      { id: "2", transactionIds: ["c"] },
    ]);
  });
});
