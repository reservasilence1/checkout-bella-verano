import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { QRCodeSVG } from "qrcode.react";
import { ArrowLeft, CheckCircle2, Copy, Info, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PaymentSteps } from "@/components/payment-steps";
import { getPixPaymentStatus } from "@/lib/pix-payment.functions";
import type { PixCharge, PixPaymentStatus } from "@/lib/pix-payment";
import { money } from "@/lib/storefront-data";
import brandLogo from "@/assets/branding/asx-helmets-transparent.png.asset.json";

const pixLogo = "/__l5e/assets-v1/dfbfb703-26ca-4a40-bb6f-c15ffdcf64c5/images--checkout--pix-logo.webp";
const remainingTime = (expiresAt: string): number => Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));

/** Brief confirmation before the customer is sent to the order page. */
const PAID_REDIRECT_DELAY_MS = 500;

export interface PixPaymentProps { charge: PixCharge; onBack: () => void; summary: ReactNode; onPaid?: () => void }

export function PixPayment({ charge, onBack, summary, onPaid }: PixPaymentProps) {
  const [copyStatus, setCopyStatus] = useState("");
  const [status, setStatus] = useState<PixPaymentStatus>("pending");
  const [statusError, setStatusError] = useState("");
  const [checking, setChecking] = useState(false);
  const [seconds, setSeconds] = useState(() => remainingTime(charge.expiresAt));
  const inFlight = useRef(false);
  // The checkout re-renders every second and hands over a new onPaid each time; reading it from a
  // ref keeps the redirect timer running instead of restarting it on every render.
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;
  const redirects = Boolean(onPaid);
  const fetchStatus = useServerFn(getPixPaymentStatus);
  const expired = status === "pending" && seconds === 0;

  const checkPayment = useCallback(async () => {
    if (inFlight.current || expired || status !== "pending") return;
    inFlight.current = true;
    setChecking(true);
    try {
      const result = await fetchStatus({ data: { transactionId: charge.transactionId } });
      if (result.ok) {
        setStatus(result.status);
        setStatusError("");
      } else setStatusError(result.error);
    } catch {
      setStatusError("Não foi possível atualizar agora. A verificação automática continuará.");
    } finally {
      inFlight.current = false;
      setChecking(false);
    }
  }, [charge.transactionId, expired, fetchStatus, status]);

  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(remainingTime(charge.expiresAt)), 1000);
    return () => window.clearInterval(timer);
  }, [charge.expiresAt]);

  useEffect(() => {
    if (status !== "pending" || expired) return;
    void checkPayment();
    const timer = window.setInterval(() => void checkPayment(), 2000);
    return () => window.clearInterval(timer);
  }, [checkPayment, expired, status]);

  // Leave the checkout only after the provider itself reported the charge as paid.
  useEffect(() => {
    if (status !== "paid" || !redirects) return;
    const timer = window.setTimeout(() => onPaidRef.current?.(), PAID_REDIRECT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [redirects, status]);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(charge.payload);
      setCopyStatus("Código Pix copiado.");
    } catch {
      setCopyStatus("Não foi possível copiar. Selecione o código acima.");
    }
  }

  const timer = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div id="pix-payment-view" className="ttc-scroll payment-layout">
      <section aria-label="Resumo do carrinho" className="ttc-card payment-summary">{summary}</section>
      <PaymentSteps />
      <section aria-labelledby="pix-payment-title" className="ttc-card payment-panel">
        <header className="payment-method"><img src={pixLogo} alt="Pix" width="56" height="28" /><div><h2 id="pix-payment-title">Pagamento via Pix</h2><p>Aprovação após confirmação do banco · <b>{money(charge.amount)}</b></p></div></header>
        <div className="payment-brand"><img src={brandLogo.url} alt="Logo ASX Capacetes" width="112" height="32" /><ShieldCheck size={18} role="img" aria-label="Loja verificada" /></div>
        {status === "paid" ? (
          <div className="payment-success" role="status"><CheckCircle2 size={42} aria-hidden="true" /><h3>Pagamento confirmado</h3><p>Recebemos a confirmação do banco. Guarde o código da transação: <b>{charge.transactionId}</b></p>{onPaid && <p>Abrindo os dados do seu pedido…</p>}</div>
        ) : expired || status === "expired" ? (
          <div className="payment-expired" role="alert"><Info size={32} aria-hidden="true" /><h3>Este código Pix expirou</h3><p>Volte para a entrega e gere uma nova cobrança. Nenhum pagamento foi confirmado.</p><Button type="button" variant="source" size="source" className="payment-copy" onClick={onBack}>Gerar novo Pix</Button></div>
        ) : status === "refunded" ? (
          <div className="payment-expired" role="status"><Info size={32} aria-hidden="true" /><h3>Pagamento devolvido</h3><p>Esta cobrança foi reembolsada. Em caso de dúvida, fale com a loja.</p></div>
        ) : (
          <>
            <div className="payment-status"><span><Info size={16} aria-hidden="true" />Aguardando pagamento · verificação automática</span><b role="timer" aria-label="Tempo restante">{timer}</b></div>
            <div className="payment-qr"><QRCodeSVG value={charge.payload} size={224} marginSize={4} level="M" title="QR Code Pix para pagamento" /></div>
            <p className="payment-instructions">Abra o app do seu banco, escaneie o QR Code ou use o <strong>Pix Copia e Cola</strong>.</p>
            <div className="payment-total"><div><small>VALOR TOTAL</small><strong>{money(charge.amount)}</strong></div><span><ShieldCheck size={30} aria-hidden="true" /><span>Aprovação<br />automática</span></span></div>
            <div className="payment-code" aria-label="Código Pix copia e cola">{charge.payload}</div>
            <Button type="button" variant="source" size="source" className="payment-copy" onClick={copyCode}><Copy size={18} aria-hidden="true" />COPIAR CÓDIGO PIX</Button>
            <p role="status" className="payment-copy-status">{copyStatus}</p>
            <Button type="button" variant="source" size="source" className="payment-back" disabled={checking} onClick={() => void checkPayment()}>{checking ? "Verificando pagamento…" : "JÁ PAGUEI — VERIFICAR PAGAMENTO"}</Button>
          </>
        )}
        {statusError && status === "pending" && !expired && <p role="status" className="payment-status-error">{statusError}</p>}
        <p className="payment-security"><LockKeyhole size={13} aria-hidden="true" />Pagamento processado com segurança pela Pagap</p>
        {status !== "paid" && !expired && status !== "expired" && <Button type="button" variant="source" size="source" className="payment-back" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />Voltar</Button>}
      </section>
      <footer className="ttc-foot payment-footer"><div><p>Formas de pagamento</p><img src={pixLogo} alt="Pix" width="32" height="32" /></div><p className="copy">© 2026 ASX Capacetes</p><div className="ttc-pill"><ShieldCheck size={14} aria-hidden="true" />Ambiente seguro</div></footer>
    </div>
  );
}
