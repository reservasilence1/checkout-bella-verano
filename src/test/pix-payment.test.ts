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
  it("charges R$ 98,53 for the 127V cooler with free shipping", () => {
    expect(calculatePixOrder(input).amount).toBe(98.53);
    expect(calculatePixOrder({ ...input, kitId: "kit2" }).amount).toBe(98.53);
  });

  it("derives the charge amount from the catalog instead of a browser-supplied total", () => {
    const body = providerChargeBody({ ...input, kitQuantity: 2 }, "https://kitferramenta4.lovable.app");
    expect(body["amount"]).toBe(197.06);
    expect(body).not.toHaveProperty("total");
  });

  it("applies the PIX7 coupon only through the existing discount rule", () => {
    expect(calculatePixOrder({ ...input, kitQuantity: 2, coupon: "PIX7" }).amount).toBe(190.06);
  });

  it("includes the selected cooler voltage in payment items", () => {
    expect(calculatePixOrder({...input,kitId:"kit2"}).items[0]?.name).toContain("Voltagem 220V");
  });
  it("rejects every retired product path", () => {
    expect(()=>calculatePixOrder({...input,helmetItems:[{produto_id:1000,modelo:"ASX",tamanho:"58",quantidade:1}]})).toThrow("anteriores");
    expect(()=>calculatePixOrder({...input,bumpSelected:true})).toThrow("anteriores");
    expect(()=>calculatePixOrder({...input,extras:[{id:"jaqueta-norisk-tornado",quantity:1}]})).toThrow("indisponível");
  });
  it("adds each extra at its sale price", () => {
    const extras = [{ id: "ventilador-mondial", quantity: 1 }, { id: "piscina-inflavel", quantity: 1 }, { id: "caixa-termica-primeplas", quantity: 1 }, { id: "lavadora-vonder", quantity: 1 }];
    expect(calculatePixOrder({ ...input, extras }).amount).toBe(418.18);
  });
  it.each([["ventilador-mondial",89.52],["piscina-inflavel",68.82],["caixa-termica-primeplas",31.49],["lavadora-vonder",129.82]] as const)("charges the configured sale price for %s", (id, price) => {
    expect(calculatePixOrder({...input,includeKit:false,extras:[{id,quantity:2}]}).amount).toBe(Math.round(price*200)/100);
  });
  it.each(["talheres-tramontina","caixa-ferramentas","guarda-chuva-vivenpro","kit-whey-creatina"])("rejects the replaced additional product %s", id => {
    expect(()=>calculatePixOrder({...input,extras:[{id,quantity:1}]})).toThrow("indisponível");
  });
  it("rejects demonstration text as a real payable PIX payload", () => {
    expect(isPayablePixPayload("DEMONSTRACAO SEM COBRANCA")).toBe(false);
    expect(isPayablePixPayload("00020101021226820014br.gov.bcb.pix520400005303986")).toBe(true);
  });
});
