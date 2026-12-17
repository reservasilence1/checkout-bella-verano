import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CheckoutPaymentMethods } from "@/components/checkout-payment-methods";

describe("Checkout payment methods", () => {
  it("keeps Pix selected when the card notice opens and closes", () => {
    render(<CheckoutPaymentMethods />);
    const pix = screen.getByRole("button", { name: "Pix — Aprovação imediata" });
    expect(pix).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Cartão de crédito — Indisponível na promoção" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Entendi, continuar com Pix" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(pix).toHaveAttribute("aria-pressed", "true");
  });
});