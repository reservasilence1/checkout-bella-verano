import { describe, expect, it } from "vitest";
import { KITS, couponDiscount, validCpf } from "@/lib/storefront-data";

describe("Imported storefront pricing", () => {
  it("sells the single SOARFLY kit at the chosen price", () => {
    expect(KITS.map(k => [k.qty, k.price])).toEqual([[1, 67.9]]);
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
describe("Variation photos in checkout", () => {
  const variations = [
    ["ASX Eagle SV Lines Grafite", "asx-eagle-sv-lines-grafite.jpg"],
    ["ASX Eagle Explorer Azul Ciano", "asx-eagle-explorer-azul-ciano.webp"],
    ["ASX Eagle Fast Fosco Amarelo", "asx-eagle-fast-fosco-amarelo.webp"],
    ["ASX Eagle SV Fast Lilás Rosa", "asx-eagle-sv-fast-lilas-rosa.webp"],
    ["ASX Eagle Street Vermelho", "asx-eagle-street-vermelho.webp"],
    ["ASX Eagle Street Preto Tiffany Rosa", "asx-eagle-street-preto-tiffany-rosa.webp"],
    ["ASX Draken Inglaterra", "asx-draken-inglaterra.webp"],
    ["ASX Draken Pilot Azul Escuro", "asx-draken-pilot-azul-escuro.webp"],
    ["ASX Draken Solid Fosco Preto", "asx-draken-solid-fosco-preto.webp"],
    ["ASX City Arrow Vermelho", "asx-city-arrow-vermelho.webp"],
    ["ASX City SV Diagon Vermelho Grafite", "asx-city-sv-diagon-vermelho-grafite.webp"],
    ["ASX City Start Preto Turquesa", "asx-city-start-preto-turquesa.webp"],
    ["ASX City SV Solid Brilho Branco", "asx-city-sv-solid-brilho-branco.webp"],
    ["ASX City SV Fosco Preto", "asx-city-sv-fosco-preto.webp"],
    ["ASX City Solid Preto Grafite", "asx-city-solid-preto-grafite.webp"],
    ["ASX City SV Diagon Fosco Rosa", "asx-city-sv-diagon-fosco-rosa.webp"],
  ];
  it.each(variations)("resolves the supplied photo for %s", (model, filename) => {
    expect(variationImageFor(model??"")).toContain(filename);
  });
  it("accepts accents, separators, casing and the Capacete prefix", () => {
    expect(variationImageFor("CAPACETE asx_eagle_sv_fast_lilas_rosa")).toContain("asx-eagle-sv-fast-lilas-rosa.webp");
  });
  it("preserves the IDs, sizes, quantities and order received from the URL", () => {
    const items = [
      {produto_id: 321, modelo: "ASX Eagle Street Vermelho", tamanho: "58", quantidade: 2},
      {produto_id: 456, modelo: "ASX Draken Inglaterra", tamanho: "60", quantidade: 1},
    ];
    const parsed = parseHelmetOrderItems(JSON.stringify(items));
    expect(parsed.map(({image: _image, ...item}) => item)).toEqual(items);
    expect(parsed.map(item => item.image)).toEqual([
      expect.stringContaining("asx-eagle-street-vermelho.webp"),
      expect.stringContaining("asx-draken-inglaterra.webp"),
    ]);
  });
  it("never uses an old or a different variation photo for unsupported models", () => {
    expect(variationImageFor("Norisk FF302 Soul Azul")).toBeUndefined();
    expect(helmetImageFor("ASX Eagle Street Azul")).toBe("");
  });
});
