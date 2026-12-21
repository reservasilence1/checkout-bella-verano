import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Storefront } from "@/routes/index";

// The checkout panel is rendered inside the storefront, so the real server
// functions and the router-bound hook are replaced: this test only checks where
// the "back" control sends the shopper.
vi.mock("@/lib/pix-payment.functions", () => ({
  createPixPayment: vi.fn(),
  getPixPaymentStatus: vi.fn(),
  getPixRateLimit: vi.fn().mockResolvedValue({ limit: 3, used: 0, blocked: false }),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));

const STORE_HOME_URL = "https://asxcapacetes.site/asx";

function renderStorefront() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Storefront />
    </QueryClientProvider>,
  );
}

function typeField(scope: Document | HTMLElement, id: string, value: string) {
  const field = (scope as HTMLElement).querySelector<HTMLElement>(`#${id}`);
  if (!field) throw new Error(`missing field #${id}`);
  fireEvent.change(field, { target: { value } });
}

/** Fills the identification screen so the checkout is allowed to reach step 2. */
function fillIdentity(scope: Document | HTMLElement) {
  typeField(scope, "email", "comprador@teste.com");
  typeField(scope, "phone", "11912345678");
  typeField(scope, "name", "Comprador de Teste");
  typeField(scope, "cpf", "52998224725");
}

describe("Checkout back button", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends the shopper to the store home from the first screen", () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });

    const { container } = renderStorefront();

    const back = container.querySelector<HTMLElement>("#checkout .ttc-back");
    expect(back).not.toBeNull();
    fireEvent.click(back as HTMLElement);

    expect(assign).toHaveBeenCalledWith(STORE_HOME_URL);
  });

  it("still steps back inside the checkout when a later screen is open", () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });

    const { container } = renderStorefront();
    fillIdentity(container);

    const next = container.querySelector<HTMLElement>('#checkout [data-ck-next="2"]');
    expect(next).not.toBeNull();
    fireEvent.click(next as HTMLElement);

    const back = container.querySelector<HTMLElement>("#checkout .ttc-back");
    fireEvent.click(back as HTMLElement);

    expect(assign).not.toHaveBeenCalled();
  });
});
