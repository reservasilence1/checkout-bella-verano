import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createPaymentDemoPayload } from "@/lib/payment-demo";
import { money } from "@/lib/storefront-data";

export interface PaymentDemoProps {
  amount: number;
  onBack: () => void;
}

export function PaymentDemo({ amount, onBack }: PaymentDemoProps) {
  const [copyStatus, setCopyStatus] = useState("");
  const payload = createPaymentDemoPayload(amount);
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(payload);
      setCopyStatus("Código demonstrativo copiado.");
    } catch {
      setCopyStatus("Não foi possível copiar. Selecione o código abaixo.");
    }
  }
  return (
    <div id="payment-demo-view" className="ttc-scroll">
      <section aria-labelledby="payment-demo-title" className="ttc-card ttc-pay">
        <div className="space-y-5 p-5 text-center">
          <p className="font-semibold text-destructive">TESTE — SEM COBRANÇA</p>
          <h2 id="payment-demo-title" className="text-xl font-bold">QR Code demonstrativo</h2>
          <p className="text-sm text-muted-foreground">Este código não é um PIX pagável. Nenhum pedido ou cobrança foi criado na Pagap.</p>
          <div className="demo-qr mx-auto w-64 max-w-full p-4">
            <QRCodeSVG value={payload} size={224} marginSize={4} level="M" title="QR Code demonstrativo não pagável" className="h-auto w-full" />
          </div>
          <p className="text-sm text-muted-foreground">Total do carrinho</p>
          <strong className="block text-2xl">{money(amount)}</strong>
          <div className="break-all rounded-md border border-border bg-muted p-3 text-left text-xs select-all" aria-label="Código demonstrativo">{payload}</div>
          <Button type="button" variant="source" size="source" className="ttc-copy" onClick={copyCode}><Copy size={18} /> Copiar código de teste</Button>
          <p role="status" className="min-h-5 text-sm">{copyStatus}</p>
          <Button type="button" variant="source" size="source" className="ttc-ghost" onClick={onBack}><ArrowLeft size={18} /> Voltar ao checkout</Button>
        </div>
      </section>
    </div>
  );
}