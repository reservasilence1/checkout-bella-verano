import { CreditCard, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const PIX_LOGO_URL = "/__l5e/assets-v1/dfbfb703-26ca-4a40-bb6f-c15ffdcf64c5/images--checkout--pix-logo.webp";

/** Card is an informational action only; the checkout remains payable by Pix. */
export function CheckoutPaymentMethods() {
  return (
    <section className="checkout-payment-methods" aria-labelledby="checkout-payment-methods-title">
      <h3 id="checkout-payment-methods-title">Forma de pagamento</h3>
      <Button type="button" variant="source" size="source" className="checkout-method-row" aria-label="Pix — Aprovação imediata" aria-pressed={true}>
        <span className="checkout-method-icon">
          <svg className="checkout-pix-mark" viewBox="0 0 32 32" aria-hidden="true">
            <rect x="11" y="2" width="10" height="10" rx="3" transform="rotate(45 16 7)" />
            <rect x="20" y="11" width="10" height="10" rx="3" transform="rotate(45 25 16)" />
            <rect x="11" y="20" width="10" height="10" rx="3" transform="rotate(45 16 25)" />
            <rect x="2" y="11" width="10" height="10" rx="3" transform="rotate(45 7 16)" />
          </svg>
        </span>
        <span className="checkout-method-copy"><strong>Pix</strong><span className="checkout-method-badge">Aprovação imediata</span></span>
        <span className="checkout-method-radio is-selected" aria-hidden="true" />
      </Button>
      <Dialog>
        <DialogTrigger asChild>
          <Button type="button" variant="source" size="source" className="checkout-method-row" aria-label="Cartão de crédito — Indisponível na promoção">
            <span className="checkout-method-icon"><CreditCard size={32} aria-hidden="true" /></span>
            <span className="checkout-method-copy"><strong>Cartão de crédito</strong><span className="checkout-method-badge">Indisponível na promoção</span></span>
            <span className="checkout-method-radio" aria-hidden="true" />
          </Button>
        </DialogTrigger>
        <DialogContent className="checkout-card-notice">
          <ShieldCheck className="checkout-card-notice-icon" size={32} aria-hidden="true" />
          <DialogHeader>
            <DialogTitle>Cartão temporariamente indisponível</DialogTitle>
            <DialogDescription>Durante a Black Friday NoRisk, o pagamento por cartão está indisponível por segurança. Para concluir seu pedido, utilize o Pix.</DialogDescription>
          </DialogHeader>
          <DialogClose asChild><Button type="button" variant="source" size="source" className="checkout-card-notice-confirm">Entendi, continuar com Pix</Button></DialogClose>
        </DialogContent>
      </Dialog>
    </section>
  );
}