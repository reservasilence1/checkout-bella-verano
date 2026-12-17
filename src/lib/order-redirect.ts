/** Session key that keeps the delivery CEP available if the payment screen is reloaded. */
export const PAID_CEP_STORAGE_KEY = "soarfly.pix-cep";

/**
 * Address of the order page for a paid checkout.
 * The CEP travels in the URL because /pedido reads it from there; an incomplete CEP is left out
 * so that page shows its own "CEP missing" message instead of a wrong lookup.
 */
export function orderPageUrl(cep: string): string {
  const cepDigits = cep.replace(/\D/g, "");
  return cepDigits.length === 8 ? `/pedido?cep=${cepDigits}` : "/pedido";
}
