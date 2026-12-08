import { describe, expect, it } from "vitest";
import { createPaymentDemoPayload } from "@/lib/payment-demo";

describe("Non-payable payment demonstration", () => {
  it("encodes the selected amount without an EMV payment payload", () => {
    const code = createPaymentDemoPayload(67.9);
    expect(code).toContain("BRL 67.90");
    expect(code).toContain("NAO PAGAVEL");
    expect(code.startsWith("000201")).toBe(false);
    expect(code).not.toContain("br.gov.bcb.pix");
  });
  it("rejects invalid demonstration amounts", () => {
    for (const amount of [0, -1, Infinity, NaN]) {
      expect(() => createPaymentDemoPayload(amount)).toThrow();
    }
  });
});