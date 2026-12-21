import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDuttyfyCharge, getDuttyfyStatus } from "@/lib/duttyfy.server";
import { duttyfyChargeBody } from "@/lib/payment-gateways";
const fetchMock = vi.fn();
const body = duttyfyChargeBody({ customerName: "Cliente Exemplo", customerDocument: "52998224725", customerEmail: "cliente@example.com", customerPhone: "11912345678" }, 67.9, "Pedido ASX Capacetes", "utm_source=teste&fbp=abc");
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); vi.stubEnv("DUTTYFY_PIX_URL_ENCRYPTED", "https://payments.example/api-pix/local-test-only"); });
describe("Duttyfy server calls", () => {
  it("creates an EMV charge from pixCode without exposing the endpoint", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ transactionId: "e674f6ae-d2ff-41e3-94b7-5b2bdc1d6276", pixCode: "00020101021226820014br.gov.bcb.pix520400005303986", status: "PENDING" })));
    const charge = await createDuttyfyCharge(body);
    expect(charge.amount).toBe(67.9);
    expect(charge).not.toHaveProperty("url");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(options.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(options.body)).utm).toBe("utm_source=teste&fbp=abc");
  });
  it("does not retry POST after a network error or reveal its credential", async () => {
    fetchMock.mockRejectedValue(new Error("failed at https://payments.example/api-pix/local-test-only"));
    await expect(createDuttyfyCharge(body)).rejects.toThrow("Verifique no painel");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("does not retry POST on a server failure", async () => {
    fetchMock.mockResolvedValue(new Response("error", { status: 503 }));
    await expect(createDuttyfyCharge(body)).rejects.toThrow("503");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("never asks fetch to error on redirects, which the hosting runtime rejects before sending", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ status: "PENDING" })));
    await getDuttyfyStatus("e674f6ae-d2ff-41e3-94b7-5b2bdc1d6276");
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: "recusado" }), { status: 400 }));
    await expect(createDuttyfyCharge(body)).rejects.toThrow("400");
    for (const call of fetchMock.mock.calls) expect((call[1] as RequestInit).redirect).toBe("manual");
  });
  it("maps only provider COMPLETED to paid", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ status: "PENDING" })));
    expect(await getDuttyfyStatus("e674f6ae-d2ff-41e3-94b7-5b2bdc1d6276")).toEqual({ status: "pending", paidAt: null });
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ status: "COMPLETED", paidAt: "2026-12-21T12:00:00Z" })));
    expect(await getDuttyfyStatus("e674f6ae-d2ff-41e3-94b7-5b2bdc1d6276")).toEqual({ status: "paid", paidAt: "2026-12-21T12:00:00Z" });
  });
});
