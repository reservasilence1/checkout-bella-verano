import { TRACKING_KEYS, type TrackingParameters } from "@/lib/utmify";

/** Session key that keeps the delivery CEP available if the payment screen is reloaded. */
export const PAID_CEP_STORAGE_KEY = "soarfly.pix-cep";

/**
 * Address of the order page for a paid checkout.
 * The CEP travels in the URL because /pedido reads it from there; an incomplete CEP is left out
 * so that page shows its own "CEP missing" message instead of a wrong lookup.
 * Every campaign parameter captured during the visit is repeated in the URL, so the tracking
 * scripts on /pedido attribute the visit to the same campaign.
 */
export interface OrderLead {
  name: string;
  document: string;
  email: string;
  phone: string;
  address: string;
  addressNumber: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
}

export function orderPageUrl(cep: string, tracking: Partial<TrackingParameters> = {}, lead?: OrderLead): string {
  const params = new URLSearchParams();
  const cepDigits = cep.replace(/\D/g, "");
  if (cepDigits.length === 8) params.set("cep", cepDigits);
  for (const key of TRACKING_KEYS) {
    const value = tracking[key]?.trim();
    if (value) params.set(key, value);
  }
  if (lead) {
    const leadValues: [string, string][] = [
      ["nome", lead.name],
      ["cpf", lead.document],
      ["email", lead.email],
      ["telefone", lead.phone],
      ["logradouro", lead.address],
      ["numero", lead.addressNumber],
      ["complemento", lead.complement],
      ["bairro", lead.neighborhood],
      ["cidade", lead.city],
      ["estado", lead.state],
    ];
    for (const [key, value] of leadValues) {
      if (value.trim()) params.set(key, value.trim());
    }
  }
  const query = params.toString();
  return query ? `/pedido?${query}` : "/pedido";
}
