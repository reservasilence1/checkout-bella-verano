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
import { variationImageFor } from "@/lib/storefront-data";
describe("Variation photos in checkout", () => {
  it("picks the photo of the selected variation", () => {
    expect(variationImageFor("Norisk FF-302 Soul Grand Prix Itália")).toContain("italia");
    expect(variationImageFor("NORISK Soul II Manty Cinza")).toContain("manty-cinza");
    expect(variationImageFor("Norisk Flow Monocolor Preto Fosco")).toContain("flow-monocolor");
    expect(variationImageFor("Norisk FF302 Soul Monocolor Preto Fosco")).toContain("ff302-soul-monocolor");
  });
});
