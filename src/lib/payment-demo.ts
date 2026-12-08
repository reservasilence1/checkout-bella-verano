// Intentionally not an EMV/PIX payload: scanning this can never transfer money.
export function createPaymentDemoPayload(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Valor de demonstração inválido.");
  }
  return `DEMONSTRACAO SEM COBRANCA | SOARFLY | BRL ${amount.toFixed(2)} | NAO PAGAVEL`;
}