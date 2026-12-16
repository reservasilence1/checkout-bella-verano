import { describe, expect, it } from "vitest";
import { buildUtmifyOrder, normalizeTracking, trackingFromSearch } from "@/lib/utmify";

describe("UTMify tracking", () => {
  it("captures campaign UTMs and click IDs from the landing URL", () => {
    expect(trackingFromSearch("?utm_source=facebook&utm_medium=paid&utm_campaign=teste_123&utm_content=criativo_01&utm_term=publico_01&utm_id=id_01&fbclid=teste123&gclid=g-1&ttclid=t-1&src=ad&sck=click&x=1")).toEqual({
      src: "ad",
      sck: "click",
      utm_source: "facebook",
      utm_medium: "paid",
      utm_campaign: "teste_123",
      utm_content: "criativo_01",
      utm_term: "publico_01",
      utm_id: "id_01",
      fbclid: "teste123",
      gclid: "g-1",
      ttclid: "t-1",
    });
  });
  it("sends the charge amount in cents with the visit UTMs", () => {
    const order = buildUtmifyOrder({
      orderId: "txn_1", status: "waiting_payment", createdAt: "2026-12-09 08:00:00", approvedDate: null,
      customer: { name: "A", email: "a@b.co", phone: "11999999999", document: "1" },
      items: [{ name: "Kit", quantity: 1, price: 67.9 }], amount: 67.9,
      tracking: normalizeTracking({ utm_source: "FB" }),
    });
    expect(order["commission"]).toMatchObject({ totalPriceInCents: 6790 });
    expect(order["trackingParameters"]).toMatchObject({ utm_source: "FB", utm_medium: null });
  });
});
