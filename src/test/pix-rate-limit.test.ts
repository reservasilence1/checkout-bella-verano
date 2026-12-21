import { describe, expect, it } from "vitest";
import { PIX_RATE_LIMIT, clientIpFromHeaders, hmacHex, isVisitorId, normalizeIp } from "@/lib/pix-rate-limit";

const headers = (values: Record<string, string>) => (name: string) => values[name];

describe("Pix rate limit identification", () => {
  it("allows 3 Pix charges per IP", () => {
    expect(PIX_RATE_LIMIT).toBe(3);
  });

  it("prefers the address set by the hosting over a forwarded-for value the visitor can send", () => {
    const ip = clientIpFromHeaders(headers({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4" }));
    expect(ip).toBe("203.0.113.7");
  });

  it("falls back to the forwarded-for chain and rejects values that are not addresses", () => {
    expect(clientIpFromHeaders(headers({ "x-forwarded-for": "198.51.100.9, 10.0.0.1" }))).toBe("198.51.100.9");
    expect(clientIpFromHeaders(headers({ "x-forwarded-for": "not-an-ip" }))).toBeNull();
    expect(clientIpFromHeaders(headers({}))).toBeNull();
  });

  it("treats every address of one IPv6 network as the same visitor", () => {
    expect(normalizeIp("2804:14c:65:8a2b:1111:2222:3333:4444")).toBe("2804:14c:65:8a2b::/64");
    expect(normalizeIp("2804:14c:65:8a2b::9")).toBe("2804:14c:65:8a2b::/64");
    expect(normalizeIp("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeIp("999.1.1.1")).toBeNull();
  });

  it("hashes the same address to the same key and never stores it in clear", async () => {
    const first = await hmacHex("secret", "ip:203.0.113.7");
    expect(first).toBe(await hmacHex("secret", "ip:203.0.113.7"));
    expect(first).not.toBe(await hmacHex("secret", "ip:203.0.113.8"));
    expect(first).not.toBe(await hmacHex("other-secret", "ip:203.0.113.7"));
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });

  it("accepts only generated visitor identifiers from the cookie", () => {
    expect(isVisitorId("3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d")).toBe(true);
    expect(isVisitorId("anything")).toBe(false);
    expect(isVisitorId(undefined)).toBe(false);
  });
});
