import { afterEach, describe, expect, it, vi } from "vitest";
import { formatCep, lookupCep } from "@/lib/cep";

afterEach(() => vi.restoreAllMocks());

describe("CEP", () => {
  it("formats as 00000-000", () => expect(formatCep("01310100")).toBe("01310-100"));
  it("falls back to BrasilAPI when ViaCEP fails", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ street: "Av. Paulista", neighborhood: "Bela Vista", city: "São Paulo", state: "SP" })));
    expect(await lookupCep("01310-100")).toEqual({ street: "Av. Paulista", neighborhood: "Bela Vista", city: "São Paulo", state: "SP" });
  });
});
