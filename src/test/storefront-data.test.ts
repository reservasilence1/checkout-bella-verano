import { describe, expect, it } from "vitest";
import { KITS, SHOP, kitFromSearch, couponDiscount, validCpf } from "@/lib/storefront-data";

describe("Imported storefront pricing", () => {
  it("sells the two cooler voltages at the owner prices", () => {
    expect(KITS.map(k => [k.subtitle, k.compare, k.price])).toEqual([["Voltagem 127V", 370.4, 98.53],["Voltagem 220V", 370.4, 98.53]]);
    expect(SHOP.map(p=>[p.id,p.compare,p.price])).toEqual([["ventilador-mondial",209.98,89.52],["piscina-inflavel",169.93,68.82],["caixa-termica-primeplas",61.65,31.49],["lavadora-vonder",335.89,129.82]]);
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
describe("New cooler catalog photos", () => {
  it.each([["Voltagem 127V","climatizador-ventisol-127v.png"],["Voltagem 220V","climatizador-ventisol-220v.png"]])("matches %s to its uploaded photo", (model, filename) => {
    expect(variationImageFor(model??"")).toContain(filename);
  });
  it("never restores a retired helmet cart from the URL", () => {
    expect(parseHelmetOrderItems(JSON.stringify([{produto_id:1000,modelo:"ASX City SV Fosco Preto",tamanho:"58",quantidade:1}]))).toEqual([]);
    expect(helmetImageFor("ASX City SV Fosco Preto")).toBe("");
  });
  it("uses the corresponding photo for each additional product", () => {
    expect(SHOP.map(p=>p.image)).toEqual([
      expect.stringContaining("ventilador-mondial.png"),expect.stringContaining("piscina-inflavel.png"),
      expect.stringContaining("caixa-termica-primeplas.png"),expect.stringContaining("lavadora-vonder.png"),
    ]);
  });
});

 describe("Checkout voltage parameters",()=>{
  it.each(["variacao","modelo","voltagem"])("selects the matching catalog voltage via %s",key=>{
   expect(kitFromSearch(new URLSearchParams({[key]:"Voltagem 127V"}))?.id).toBe("kit1");
   expect(kitFromSearch(new URLSearchParams({[key]:"220V"}))?.id).toBe("kit2");
  });
  it("accepts numeric and normalized voltage values without reviving retired versions",()=>{
   expect(kitFromSearch(new URLSearchParams("voltagem=220"))?.id).toBe("kit2");
   expect(kitFromSearch(new URLSearchParams("variacao=voltagem+127+v"))?.id).toBe("kit1");
   expect(kitFromSearch(new URLSearchParams("variacao=Versão+62W"))).toBeUndefined();
   expect(kitFromSearch(new URLSearchParams("voltagem=110V"))).toBeUndefined();
   expect(kitFromSearch(new URLSearchParams("modelo=Climatizador&voltagem=220V"))?.id).toBe("kit2");
  });
 });
