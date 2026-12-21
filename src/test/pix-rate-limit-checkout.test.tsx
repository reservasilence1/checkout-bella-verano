import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PIX_RATE_LIMIT_MESSAGE, PIX_RATE_LIMIT_TITLE } from "@/lib/pix-rate-limit";
import { Storefront } from "@/routes/index";

const mocks = vi.hoisted(() => ({ createPixPayment: vi.fn(), getPixRateLimit: vi.fn() }));
vi.mock("@/lib/pix-payment.functions", () => ({
  createPixPayment: mocks.createPixPayment,
  getPixPaymentStatus: vi.fn(),
  getPixRateLimit: mocks.getPixRateLimit,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));

function renderCheckout() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Storefront />
    </QueryClientProvider>,
  );
}

function fillCheckout(container: HTMLElement) {
  const values: Record<string, string> = {
    email: "comprador@teste.com", phone: "11912345678", name: "Comprador de Teste", cpf: "52998224725",
    cep: "69301000", street: "Avenida Teste", number: "100", neighborhood: "Centro", city: "Boa Vista", state: "RR",
  };
  for (const [id, value] of Object.entries(values)) {
    const field = container.querySelector<HTMLElement>(`#${id}`);
    if (!field) throw new Error(`missing field #${id}`);
    fireEvent.change(field, { target: { value } });
  }
}

function submit(container: HTMLElement) {
  const form = container.querySelector<HTMLElement>("#checkout-form");
  if (!form) throw new Error("missing checkout form");
  fireEvent.submit(form);
}

const payButton = (container: HTMLElement) => container.querySelector<HTMLButtonElement>("#pay-btn");

describe("Pix generation limit in the checkout", () => {
  beforeEach(() => {
    mocks.createPixPayment.mockReset();
    mocks.getPixRateLimit.mockReset();
  });

  it("blocks the button and creates no charge when the 3 attempts were used", async () => {
    mocks.getPixRateLimit.mockResolvedValue({ limit: 3, used: 3, blocked: true });
    const { container, findByText } = renderCheckout();
    expect(await findByText(PIX_RATE_LIMIT_TITLE)).toBeTruthy();
    expect(await findByText(PIX_RATE_LIMIT_MESSAGE)).toBeTruthy();
    expect(payButton(container)?.disabled).toBe(true);

    fillCheckout(container);
    submit(container);
    expect(mocks.createPixPayment).not.toHaveBeenCalled();
  });

  it("keeps the button available while attempts remain", async () => {
    mocks.getPixRateLimit.mockResolvedValue({ limit: 3, used: 2, blocked: false });
    const { container, queryByText } = renderCheckout();
    await waitFor(() => expect(mocks.getPixRateLimit).toHaveBeenCalled());
    expect(queryByText(PIX_RATE_LIMIT_TITLE)).toBeNull();
    expect(payButton(container)?.disabled).toBe(false);
  });

  it("shows the block when the server refuses the fourth attempt", async () => {
    mocks.getPixRateLimit.mockResolvedValue({ limit: 3, used: 0, blocked: false });
    mocks.createPixPayment.mockResolvedValue({ ok: false, error: PIX_RATE_LIMIT_MESSAGE, code: "rate_limited" });
    const { container, findByText } = renderCheckout();
    await waitFor(() => expect(mocks.getPixRateLimit).toHaveBeenCalled());
    fillCheckout(container);
    submit(container);

    expect(await findByText(PIX_RATE_LIMIT_TITLE)).toBeTruthy();
    expect(mocks.createPixPayment).toHaveBeenCalledTimes(1);
    expect(payButton(container)?.disabled).toBe(true);
  });
});
