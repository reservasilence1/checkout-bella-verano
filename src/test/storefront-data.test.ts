import { describe, expect, it } from "vitest";
import { KITS, SHOP, couponDiscount, validCpf } from "@/lib/storefront-data";

describe("Imported storefront pricing", () => {
  it("sells the two fan versions at the owner prices", () => {
    expect(KITS.map(k => [k.subtitle, k.compare, k.price])).toEqual([["Versão 120W", 106.2, 31.86],["Versão 62W", 83.1, 24.93]]);
    expect(SHOP.map(p=>[p.id,p.compare,p.price])).toEqual([["talheres-tramontina",153.94,66.82],["caixa-ferramentas",199.68,59.43],["guarda-chuva-vivenpro",68.98,29.48],["kit-whey-creatina",338.84,126.78]]);
  });
  it("requires the source minimum subtotal for OMO5", () => {
    expect(couponDiscount("OMO5", 14.99)).toBe(0);
    expect(couponDiscount("OMO5", 15)).toBe(5);
  });
  it("requires the source minimum subtotal for PIX7", () => {
    expect(couponDiscount("PIX7", 49.99)).toBe(0);
    expect(couponDiscount("PIX7", 50)).toBe(7);
  });
  it("does not apply the unavailable PROMO15 coupon", () => {
    expect(couponDiscount("PROMO15", 129.9)).toBe(0);
  });
  it("checks CPF digits and rejects repeated values", () => {
    expect(validCpf("529.982.247-25")).toBe(true);
    expect(validCpf("529.982.247-24")).toBe(false);
    expect(validCpf("111.111.111-11")).toBe(false);
  });
});
import { helmetImageFor, parseHelmetOrderItems, variationImageFor } from "@/lib/storefront-data";
describe("New fan catalog photos", () => {
  it.each([["Versão 120W","ventilador-120w.png"],["Versão 62W","ventilador-62w.png"]])("matches %s to its uploaded photo", (model, filename) => {
    expect(variationImageFor(model??"")).toContain(filename);
  });
  it("never restores a retired helmet cart from the URL", () => {
    expect(parseHelmetOrderItems(JSON.stringify([{produto_id:1000,modelo:"ASX City SV Fosco Preto",tamanho:"58",quantidade:1}]))).toEqual([]);
    expect(helmetImageFor("ASX City SV Fosco Preto")).toBe("");
  });
  it("uses the corresponding photo for each additional product", () => {
    expect(SHOP.map(p=>p.image)).toEqual([
      expect.stringContaining("talheres-tramontina.png"),expect.stringContaining("caixa-ferramentas.png"),
      expect.stringContaining("guarda-chuva-vivenpro-preto.png"),expect.stringContaining("kit-whey-creatina.png"),
    ]);
  });
});
