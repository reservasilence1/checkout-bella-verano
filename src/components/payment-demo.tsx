import { useState, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, ArrowLeft, ShieldCheck, Info, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createPaymentDemoPayload } from "@/lib/payment-demo";
import { money } from "@/lib/storefront-data";
import { cn } from "@/lib/utils";

const pixLogo = "/__l5e/assets-v1/dfbfb703-26ca-4a40-bb6f-c15ffdcf64c5/images--checkout--pix-logo.webp";

export interface PaymentDemoProps {
  amount: number;
  onBack: () => void;
  summary: ReactNode;
}

export function PaymentDemo({ amount, onBack, summary }: PaymentDemoProps) {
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
    <div id="payment-demo-view" className="ttc-scroll payment-layout">
      <section aria-label="Resumo do carrinho" className="ttc-card payment-summary">{summary}</section>
      <nav aria-label="Etapas do checkout" className="ttc-card payment-progress">
        <ol>
          {["Identificação", "Entrega", "Pagamento"].map((label, index) => (
            <li key={label} className={cn("payment-step", index === 2 && "is-current")} aria-current={index === 2 ? "step" : undefined}>
              <span className="payment-step-dot">{index + 1}</span><span>{label}</span>
            </li>
          ))}
        </ol>
      </nav>
      <section aria-labelledby="payment-demo-title" className="ttc-card payment-panel">
        <header className="payment-method">
          <img src={pixLogo} alt="Pix" width="56" height="28" />
          <div><h2 id="payment-demo-title">Pagamento via Pix</h2><p>QR Code demonstrativo · <b>{money(amount)}</b></p></div>
        </header>
        <div className="payment-brand"><strong>SOARFLY</strong><span>Tools BR</span><ShieldCheck size={18} aria-hidden="true" /></div>
        <div className="payment-status"><span><Info size={16} aria-hidden="true" />Teste — sem cobrança</span><b>NÃO PAGÁVEL</b></div>
        <div className="payment-qr demo-qr">
          <QRCodeSVG value={payload} size={224} marginSize={4} level="M" title="QR Code demonstrativo não pagável" />
        </div>
        <p className="payment-instructions">Este código não é um PIX pagável. Nenhum pedido ou cobrança foi criado na Pagap.</p>
        <div className="payment-total">
          <div><small>VALOR TOTAL</small><strong>{money(amount)}</strong></div>
          <span><ShieldCheck size={30} aria-hidden="true" /><span>Sem cobrança<br />Demonstração</span></span>
        </div>
        <div className="payment-code" aria-label="Código demonstrativo">{payload}</div>
        <Button type="button" variant="source" size="source" className="payment-copy" onClick={copyCode}><Copy size={18} aria-hidden="true" />Copiar código de teste</Button>
        <p role="status" className="payment-copy-status">{copyStatus}</p>
        <p className="payment-security"><LockKeyhole size={13} aria-hidden="true" />Nenhum pagamento será realizado neste teste</p>
        <Button type="button" variant="source" size="source" className="payment-back" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />Voltar ao checkout</Button>
      </section>
      <footer className="ttc-foot payment-footer">
        <div><p>Formas de pagamento</p><img src={pixLogo} alt="Pix" width="32" height="32" /></div>
        <p className="copy">© 2026 SOARFLY Tools BR</p>
        <div className="ttc-pill"><ShieldCheck size={14} aria-hidden="true" />Ambiente de demonstração</div>
      </footer>
    </div>
  );
}