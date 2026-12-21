import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Storefront } from "@/routes/index";

const mocks = vi.hoisted(() => ({ createPixPayment: vi.fn() }));
vi.mock("@/lib/pix-payment.functions", () => ({
  createPixPayment: mocks.createPixPayment,
  getPixPaymentStatus: vi.fn(),
  getPixRateLimit: vi.fn().mockResolvedValue({ limit: 3, used: 0, blocked: false }),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));

function renderCheckout() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Storefront />
    </QueryClientProvider>,
  );
}

function fill(container: HTMLElement, id: string, value: string) {
  const field = container.querySelector<HTMLElement>(`#${id}`);
  if (!field) throw new Error(`missing field #${id}`);
  fireEvent.change(field, { target: { value } });
}

function fillAddress(container: HTMLElement) {
  fill(container, "cep", "69301000");
  fill(container, "street", "Avenida Teste");
  fill(container, "number", "100");
  fill(container, "neighborhood", "Centro");
  fill(container, "city", "Boa Vista");
  fill(container, "state", "RR");
}

function fillIdentity(container: HTMLElement, phone: string) {
  fill(container, "email", "comprador@teste.com");
  fill(container, "phone", phone);
  fill(container, "name", "Comprador de Teste");
  fill(container, "cpf", "52998224725");
}

function submitCheckout(container: HTMLElement) {
  const form = container.querySelector<HTMLElement>("#checkout-form");
  if (!form) throw new Error("missing checkout form");
  fireEvent.submit(form);
}

describe("PIX checkout validation", () => {
  beforeEach(() => {
    mocks.createPixPayment.mockReset();
    mocks.createPixPayment.mockResolvedValue({ ok: false, error: "Falha controlada" });
  });

  it("highlights a phone rejected by the server without creating a charge", async () => {
    const { container } = renderCheckout();
    fillIdentity(container, "119123456789");
    const next = container.querySelector<HTMLElement>('[data-ck-next="2"]');
    if (!next) throw new Error("missing next button");
    fireEvent.click(next);
    fillAddress(container);
    submitCheckout(container);

    await waitFor(() => {
      const firstStep = container.querySelector<HTMLElement>('[data-ck-step="1"]');
      expect(firstStep?.hidden).toBe(false);
    });
    const phoneError = container.querySelector<HTMLElement>('[data-error-for="phone"]');
    expect(phoneError?.hidden).toBe(false);
    expect(mocks.createPixPayment).not.toHaveBeenCalled();
  });

  it("accepts a valid Boa Vista address with JADLOG and calls charge creation once", async () => {
    const { container } = renderCheckout();
    fillIdentity(container, "11912345678");
    const next = container.querySelector<HTMLElement>('[data-ck-next="2"]');
    if (!next) throw new Error("missing next button");
    fireEvent.click(next);
    const shipping = container.querySelector<HTMLElement>('[data-ship="jadlog"]');
    if (!shipping) throw new Error("missing JADLOG option");
    fireEvent.click(shipping);
    fillAddress(container);
    submitCheckout(container);

    await waitFor(() => expect(mocks.createPixPayment).toHaveBeenCalledTimes(1));
    expect(mocks.createPixPayment.mock.calls[0]?.[0]).toMatchObject({
      data: { city: "Boa Vista", state: "RR", shippingId: "jadlog" },
    });
  });
});
