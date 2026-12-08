import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PixPayment } from "@/components/pix-payment";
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
});
