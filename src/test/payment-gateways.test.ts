import { describe, expect, it } from "vitest";
import { duttyfyChargeBody, duttyfyStatusSchema, selectGateway } from "@/lib/payment-gateways";
import { pixChargeSchema, transactionIdSchema } from "@/lib/pix-payment";

const customer = { customerName: "Cliente Exemplo", customerDocument: "529.982.247-25", customerEmail: "cliente@example.com", customerPhone: "+55 (11) 91234-5678" };
const settings = { order: "pagap", freight: "pagap" } as const;
const availability = { pagap: true, duttyfy: true };
describe("Independent gateway selection", () => {
  it("switches the main checkout without changing freight", () => {
    expect(selectGateway(settings, "order", "duttyfy", availability)).toEqual({ order: "duttyfy", freight: "pagap" });
  });
  it("switches freight without changing the main checkout", () => {
    expect(selectGateway(settings, "freight", "duttyfy", availability)).toEqual({ order: "pagap", freight: "duttyfy" });
  });
  it("refuses a gateway without a credential", () => {
    expect(() => selectGateway(settings, "order", "duttyfy", { pagap: true, duttyfy: false })).toThrow("não está configurado");
  });
});
describe("Duttyfy payment contract", () => {
  it("sends cents, digit-only payer data, and the complete raw query unchanged", () => {
    const raw = "utm_source=FB&fbp=fb.1.123&checkouturl=https%3A%2F%2Fcheckout.example&custom=a%2Bb&itens=%5B%5D";
    expect(duttyfyChargeBody(customer, 67.9, "Pedido ASX Capacetes", raw)).toEqual({
      amount: 6790, customer: { name: customer.customerName, document: "52998224725", email: customer.customerEmail, phone: "11912345678" },
      item: { title: "Pedido ASX Capacetes", price: 6790, quantity: 1 }, paymentMethod: "PIX", utm: raw,
    });
  });
  it("rejects invalid phones before calling the gateway", () => {
    expect(() => duttyfyChargeBody({ ...customer, customerPhone: "123" }, 67.9, "Pedido", "")).toThrow("Telefone inválido");
  });
  it("supports a saved UUID charge without breaking legacy Pagap charges", () => {
    for (const transactionId of ["txn_antigo-123", "e674f6ae-d2ff-41e3-94b7-5b2bdc1d6276"]) {
      expect(transactionIdSchema.safeParse({ transactionId }).success).toBe(true);
      expect(pixChargeSchema.safeParse({ transactionId, payload: "00020101021226820014br.gov.bcb.pix520400005303986", expiresAt: "2099-01-01T00:00:00Z", amount: 67.9 }).success).toBe(true);
    }
  });
  it("never accepts COMPLETED without a valid paidAt", () => {
    expect(duttyfyStatusSchema.safeParse({ status: "COMPLETED" }).success).toBe(false);
    expect(duttyfyStatusSchema.safeParse({ status: "COMPLETED", paidAt: "2026-12-21T12:00:00Z" }).success).toBe(true);
  });
});
