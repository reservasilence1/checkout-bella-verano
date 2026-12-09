/** Address found for a CEP; empty strings when the CEP covers a whole city. */
export interface CepAddress { street: string; neighborhood: string; city: string; state: string }

const onlyDigits = (value: string): string => value.replace(/\D/g, "");

/** Formats typed CEP as 00000-000. */
export function formatCep(value: string): string {
  const d = onlyDigits(value).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

async function viaCep(cep: string): Promise<CepAddress | null> {
  const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`ViaCEP ${res.status}`);
  const data = (await res.json()) as Record<string, unknown>;
  if (data["erro"]) return null;
  return { street: text(data["logradouro"]), neighborhood: text(data["bairro"]), city: text(data["localidade"]), state: text(data["uf"]).toUpperCase() };
}

async function brasilApi(cep: string): Promise<CepAddress | null> {
  const res = await fetch(`https://brasilapi.com.br/api/cep/v1/${cep}`, { signal: AbortSignal.timeout(6000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`BrasilAPI ${res.status}`);
  const data = (await res.json()) as Record<string, unknown>;
  return { street: text(data["street"]), neighborhood: text(data["neighborhood"]), city: text(data["city"]), state: text(data["state"]).toUpperCase() };
}

/** Looks up a CEP in ViaCEP, falling back to BrasilAPI when ViaCEP fails or does not know it. */
export async function lookupCep(value: string): Promise<CepAddress | null> {
  const cep = onlyDigits(value);
  if (cep.length !== 8) return null;
  try {
    const found = await viaCep(cep);
    if (found) return found;
  } catch {
    // Fall through to the second provider.
  }
  return brasilApi(cep);
}
