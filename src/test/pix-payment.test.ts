import { describe, expect, it } from "vitest";
import { calculatePixOrder, isPayablePixPayload, providerChargeBody, type PixPaymentInput } from "@/lib/pix-payment";

const input: PixPaymentInput = {
  orderItems: [],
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
  it("charges the configured price for each cooler voltage with free shipping", () => {
    expect(calculatePixOrder(input).amount).toBe(98.92);
    expect(calculatePixOrder({ ...input, kitId: "kit2" }).amount).toBe(129.61);
  });

  it("derives the charge amount from the catalog instead of a browser-supplied total", () => {
    const body = providerChargeBody({ ...input, kitQuantity: 2 }, "https://kitferramenta4.lovable.app");
    expect(body["amount"]).toBe(197.84);
    expect(providerChargeBody({ ...input, kitId: "kit2", kitQuantity: 2 }, "https://kitferramenta4.lovable.app")["amount"]).toBe(259.22);
    expect(body).not.toHaveProperty("total");
  });

  it("applies the PIX7 coupon only through the existing discount rule", () => {
    expect(calculatePixOrder({ ...input, kitQuantity: 2, coupon: "PIX7" }).amount).toBe(190.84);
    expect(calculatePixOrder({ ...input, kitId: "kit2", kitQuantity: 2, coupon: "PIX7" }).amount).toBe(252.22);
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
    expect(calculatePixOrder({ ...input, extras }).amount).toBe(418.57);
  });
  it.each([["ventilador-mondial",89.52],["piscina-inflavel",68.82],["caixa-termica-primeplas",31.49],["lavadora-vonder",129.82]] as const)("charges the configured sale price for %s", (id, price) => {
    expect(calculatePixOrder({...input,includeKit:false,extras:[{id,quantity:2}]}).amount).toBe(Math.round(price*200)/100);
  });
  it.each(["talheres-tramontina","caixa-ferramentas","guarda-chuva-vivenpro","kit-whey-creatina"])("rejects the replaced additional product %s", id => {
    expect(()=>calculatePixOrder({...input,extras:[{id,quantity:1}]})).toThrow("indisponível");
  });
  it("charges product 4000 at the updated 127V price from the URL cart", () => {
    expect(calculatePixOrder({ ...input, includeKit: false, orderItems: [
      { produto_id: 4000, tamanho: "Único", quantidade: 1 },
    ] }).amount).toBe(98.92);
  });
  it("calculates the documented URL cart using catalog prices", () => {
    const order = calculatePixOrder({ ...input, includeKit: false, orderItems: [
      { produto_id: 4001, tamanho: "Único", quantidade: 1 },
      { produto_id: 5002, tamanho: "39/40", quantidade: 2 },
    ] });
    expect(order.amount).toBe(179.39);
    expect(order.items.map(item => [item.name, item.quantity, item.price])).toEqual([
      ["Climatizador Ventisol 5 em 1 CLIN16 Pro 3 Velocidades 16L 130W - Cinza — Voltagem 220V", 1, 129.61],
      ["Chinelo Havaianas Tradicional com Bandeira do Brasil — Tamanho 39/40", 2, 24.89],
    ]);
  });
  it.each([3000, 3001, 3002, 3003])("rejects retired URL product %s", produtoId => {
    expect(() => calculatePixOrder({ ...input, includeKit: false, orderItems: [{ produto_id: produtoId, tamanho: "Único", quantidade: 1 }] })).toThrow("não cadastrado");
  });
  it("rejects an invalid size and a duplicated main product path", () => {
    expect(() => calculatePixOrder({ ...input, includeKit: false, orderItems: [{ produto_id: 5002, tamanho: "35/36", quantidade: 1 }] })).toThrow("Tamanho inválido");
    expect(() => calculatePixOrder({ ...input, orderItems: [{ produto_id: 4000, tamanho: "Único", quantidade: 1 }] })).toThrow("apenas uma vez");
  });
  it("rejects demonstration text as a real payable PIX payload", () => {
    expect(isPayablePixPayload("DEMONSTRACAO SEM COBRANCA")).toBe(false);
    expect(isPayablePixPayload("00020101021226820014br.gov.bcb.pix520400005303986")).toBe(true);
  });
});
