import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ session: { data: {} as { version?: string }, update: vi.fn(), clear: vi.fn() }, origin: "https://checkout.example" }));
vi.mock("@tanstack/react-start/server", () => ({
  useSession: vi.fn(async () => mocks.session), setResponseHeader: vi.fn(),
  getRequestHeader: () => mocks.origin, getRequestUrl: () => new URL("https://checkout.example/painel"),
}));
import { passwordMatches, requirePanelAccess, requirePanelOrigin, unlockPanel } from "@/lib/gateway-panel.server";
beforeEach(() => {
  vi.stubEnv("GATEWAY_PANEL_PASSWORD", "local-test-only-password");
  vi.stubEnv("GATEWAY_PANEL_SESSION_SECRET", "local-test-only-encryption-key-with-at-least-32-chars");
  mocks.session.data = {}; mocks.session.update.mockReset(); mocks.origin = "https://checkout.example";
  mocks.session.update.mockImplementation(async (data: { version: string }) => { mocks.session.data = data; });
});
describe("Password-only gateway panel security", () => {
  it("denies management access without a verified session", async () => {
    await expect(requirePanelAccess()).rejects.toThrow("Acesso negado");
  });
  it("does not unlock with an incorrect password", async () => {
    expect(await unlockPanel("incorrect")).toBe(false);
    expect(mocks.session.update).not.toHaveBeenCalled();
  });
  it("unlocks with the correct password and invalidates access after password rotation", async () => {
    expect(await unlockPanel("local-test-only-password")).toBe(true);
    await expect(requirePanelAccess()).resolves.toBeUndefined();
    vi.stubEnv("GATEWAY_PANEL_PASSWORD", "rotated-local-test-password");
    await expect(requirePanelAccess()).rejects.toThrow("Acesso negado");
  });
  it("rejects a mutation from another origin", () => {
    mocks.origin = "https://unrelated.example";
    expect(() => requirePanelOrigin()).toThrow("não autorizada");
  });
  it("handles different password lengths without unlocking", () => {
    expect(passwordMatches("short", "much-longer-password")).toBe(false);
  });
});
