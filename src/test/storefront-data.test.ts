import { describe, expect, it } from "vitest";
import { KITS, SHOP, EXTERNAL_PRODUCTS, kitFromSearch, couponDiscount, validCpf } from "@/lib/storefront-data";

describe("Imported storefront pricing", () => {
  it("sells the two cooler voltages at the owner prices", () => {
    expect(KITS.map(k => [k.subtitle, k.compare, k.price])).toEqual([["Voltagem 127V", 370.4, 98.92],["Voltagem 220V", 558.99, 129.61]]);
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
import { helmetImageFor, parseHelmetOrderItems, parseOrderItems, variationImageFor } from "@/lib/storefront-data";
describe("New cooler catalog photos", () => {
  it.each([["Voltagem 127V","climatizador-ventisol-127v.png"],["Voltagem 220V","climatizador-ventisol-220v.png"]])("matches %s to its uploaded photo", (model, filename) => {
    expect(variationImageFor(model??"")).toContain(filename);
  });
  it("never restores a retired helmet cart from the URL", () => {
    expect(parseHelmetOrderItems(JSON.stringify([{produto_id:1000,modelo:"ASX City SV Fosco Preto",tamanho:"58",quantidade:1}]))).toEqual([]);
    expect(helmetImageFor("ASX City SV Fosco Preto")).toBe("");
  });
  it("registers every product and price from the store handoff document", () => {
    expect(EXTERNAL_PRODUCTS.map(product => [product.produto_id, product.price])).toEqual([
      [4000, 98.92], [4001, 129.61], [5000, 58.93], [5001, 49.68], [5002, 24.89], [5003, 186.92],
      [2000, 31.86], [2001, 24.93], [2002, 48.92], [2003, 69.31],
    ]);
  });
  it("keeps the owner original prices in URL carts, ignoring supplied prices", () => {
    const expected = [[4000,370.4,98.92],[4001,558.99,129.61],[5000,139.8,58.93],[5001,78.9,49.68],[5002,59.9,24.89],[5003,729.9,186.92]];
    const items = parseOrderItems(JSON.stringify(expected.map(([produto_id]) => ({produto_id,tamanho:produto_id===5002?"39/40":"Único",quantidade:1,compare:1,price:1}))));
    expect(items.map(item => [item.produto_id,item.compare,item.price])).toEqual(expected);
  });
  it("uses the corresponding photo for each additional product", () => {
    expect(SHOP.map(p=>p.image)).toEqual([
      expect.stringContaining("ventilador-mondial.png"),expect.stringContaining("piscina-inflavel.png"),
      expect.stringContaining("caixa-termica-primeplas.png"),expect.stringContaining("lavadora-vonder.png"),
    ]);
  });
});

describe("Store URL cart handoff",()=>{
  it("reads the documented cart once and uses catalog names and prices",()=>{
    const items=parseOrderItems(JSON.stringify([
      {produto_id:4001,modelo:"Nome adulterado",tamanho:"Único",cor:"Branco e Cinza",quantidade:1,price:1},
      {produto_id:5002,modelo:"Outro nome",tamanho:"39/40",cor:"Conforme imagem",quantidade:2},
    ]));
    expect(items.map(item=>[item.produto_id,item.modelo,item.tamanho,item.quantidade,item.price])).toEqual([
      [4001,"Climatizador Ventisol 5 em 1 CLIN16 Pro 3 Velocidades 16L 130W - Cinza — Voltagem 220V","Único",1,129.61],
      [5002,"Chinelo Havaianas Tradicional com Bandeira do Brasil","39/40",2,24.89],
    ]);
    expect(items[1]?.image).toContain("produto-chinelo-havaianas.png");
  });
  it("rejects retired IDs, invalid sizes and quantities outside the handoff contract",()=>{
    expect(()=>parseOrderItems(JSON.stringify([{produto_id:3000,tamanho:"Único",quantidade:1}]))).toThrow("não cadastrado");
    expect(()=>parseOrderItems(JSON.stringify([{produto_id:5002,tamanho:"35/36",quantidade:1}]))).toThrow("Tamanho inválido");
    expect(()=>parseOrderItems(JSON.stringify([{produto_id:5000,tamanho:"Único",quantidade:21}]))).toThrow("Quantidade inválida");
    expect(()=>parseOrderItems("not-json")).toThrow("inválido");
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
