import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PixPayment } from "@/components/pix-payment";
import { orderPageUrl } from "@/lib/order-redirect";
import type { PixCharge } from "@/lib/pix-payment";

const mocks = vi.hoisted(() => ({ getStatus: vi.fn() }));
vi.mock("@/lib/pix-payment.functions", () => ({ getPixPaymentStatus: mocks.getStatus }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));

const charge: PixCharge = {
  transactionId: "txn_teste-confirmacao",
  payload: "00020101021226820014br.gov.bcb.pix520400005303986",
  expiresAt: "2099-12-08T15:06:26.413Z",
  amount: 67.9,
};

describe("PIX payment confirmation", () => {
  beforeEach(() => {
    mocks.getStatus.mockReset();
    mocks.getStatus.mockResolvedValue({ ok: true, status: "paid", amount: 67.9, paidAt: "2026-12-08T14:30:00Z" });
  });

  it("shows confirmation only when the provider reports paid", async () => {
    render(<PixPayment charge={charge} summary={<div>Resumo</div>} onBack={vi.fn()} />);
    expect(screen.queryByText("Pagamento confirmado")).not.toBeInTheDocument();
    expect(await screen.findByText("Pagamento confirmado")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "COPIAR CÓDIGO PIX" })).not.toBeInTheDocument();
    expect(mocks.getStatus).toHaveBeenCalledWith({ data: { transactionId: charge.transactionId } });
  });

  it("sends the customer to the order page only after the provider reports paid", async () => {
    const onPaid = vi.fn();
    mocks.getStatus.mockResolvedValue({ ok: true, status: "pending", amount: 67.9, paidAt: null });
    const view = render(<PixPayment charge={charge} summary={<div>Resumo</div>} onBack={vi.fn()} onPaid={onPaid} />);
    await screen.findByRole("button", { name: "COPIAR CÓDIGO PIX" });
    await waitFor(() => expect(mocks.getStatus).toHaveBeenCalled());
    expect(onPaid).not.toHaveBeenCalled();
    view.unmount();

    mocks.getStatus.mockResolvedValue({ ok: true, status: "paid", amount: 67.9, paidAt: "2026-12-08T14:30:00Z" });
    render(<PixPayment charge={charge} summary={<div>Resumo</div>} onBack={vi.fn()} onPaid={onPaid} />);
    await waitFor(() => expect(onPaid).toHaveBeenCalledTimes(1), { timeout: 4000 });
  });

  it("still redirects while the checkout keeps re-rendering with a new callback", async () => {
    const onPaid = vi.fn();
    const view = render(<PixPayment charge={charge} summary={<div>Resumo</div>} onBack={vi.fn()} onPaid={() => onPaid()} />);
    await screen.findByText("Pagamento confirmado");
    // The real checkout re-renders once per second; re-render faster than the redirect delay.
    const rerender = window.setInterval(() => {
      view.rerender(<PixPayment charge={charge} summary={<div>Resumo</div>} onBack={vi.fn()} onPaid={() => onPaid()} />);
    }, 300);
    try {
      await waitFor(() => expect(onPaid).toHaveBeenCalledTimes(1), { timeout: 4000 });
    } finally {
      window.clearInterval(rerender);
    }
  });

  it("passes the delivery CEP to the order page through the URL", () => {
    expect(orderPageUrl("69301-000")).toBe("/pedido?cep=69301000");
    expect(orderPageUrl("6930")).toBe("/pedido");
  });

  it("repeats every captured campaign parameter in the order page URL", () => {
    const url = orderPageUrl("69301000", { utm_source: "facebook", utm_campaign: "black friday", utm_medium: null, src: " ", fbclid: "abc123" });
    const params = new URL(url, "https://checkout.lojanr.shop").searchParams;
    expect(Object.fromEntries(params)).toEqual({ cep: "69301000", src: undefined, utm_source: "facebook", utm_campaign: "black friday", fbclid: "abc123" });
  });
});
