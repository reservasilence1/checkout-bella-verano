import { describe, expect, it } from "vitest";
import { calculatePixOrder, isPayablePixPayload, providerChargeBody, type PixPaymentInput } from "@/lib/pix-payment";

const input: PixPaymentInput = {
  helmetItems: [],
  customerName: "Cliente Exemplo",
  customerDocument: "41836295782",
  customerEmail: "cliente@example.com",
  customerPhone: "(11) 91234-5678",
  postalCode: "01310-100",
  address: "Avenida Paulista",
  addressNumber: "1000",
  complement: "",
  neighborhood: "Bela Vista",
  city: "São Paulo",
  state: "SP",
  includeKit: true,
  kitId: "kit1",
  kitQuantity: 1,
  extras: [],
  bumpSelected: false,
  coupon: "",
  shippingId: "free",
};

describe("Real PIX charge rules", () => {
  it("charges R$ 67.90 for one SOARFLY kit with free shipping", () => {
    expect(calculatePixOrder(input).amount).toBe(67.9);
  });

  it("derives the charge amount from the catalog instead of a browser-supplied total", () => {
    const body = providerChargeBody({ ...input, kitQuantity: 2 }, "https://kitferramenta4.lovable.app");
    expect(body["amount"]).toBe(135.8);
    expect(body).not.toHaveProperty("total");
  });

  it("applies the PIX7 coupon only through the existing discount rule", () => {
    expect(calculatePixOrder({ ...input, coupon: "PIX7" }).amount).toBe(60.9);
  });

  it("rejects demonstration text as a real payable PIX payload", () => {
    expect(isPayablePixPayload("DEMONSTRACAO SEM COBRANCA")).toBe(false);
    expect(isPayablePixPayload("00020101021226820014br.gov.bcb.pix520400005303986")).toBe(true);
  });
});
