const UTMIFY_URL = "https://api.utmify.com.br/api-credentials/orders";

/** Sends one order event to UTMify. Failures are logged and never block the checkout. */
export async function sendUtmifyOrder(order: Record<string, unknown>): Promise<boolean> {
  const token = process.env["UTMIFY_API_TOKEN"];
  if (!token) {
    console.error("UTMify token is not configured.");
    return false;
  }
  try {
    const response = await fetch(UTMIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-token": token },
      body: JSON.stringify(order),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.error(`UTMify request failed [${response.status}]: ${await response.text()}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error("UTMify request did not complete:", error instanceof Error ? error.message : "unknown error");
    return false;
  }
}
