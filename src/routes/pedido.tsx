import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { createFileRoute } from "@tanstack/react-router";
import { QRCodeSVG } from "qrcode.react";
import { AlertCircle, Check, CheckCircle2, Copy, FileText, LoaderCircle, MapPin, Package, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FREIGHT_ADJUSTMENT_AMOUNT, type PixCharge, type PixPaymentStatus } from "@/lib/pix-payment";
import { createFreightPixPayment, getFreightPixPaymentStatus, getPixRateLimit } from "@/lib/pix-payment.functions";
import { PIX_RATE_LIMIT, PIX_RATE_LIMIT_QUERY_KEY, type PixRateLimitState } from "@/lib/pix-rate-limit";
import { PixLimitNotice } from "@/components/pix-limit-notice";
import storeAvatar from "@/assets/branding/ventisol-logo.png.asset.json";
import { lookupCep, type CepAddress } from "@/lib/cep";
import { money } from "@/lib/storefront-data";

export const Route = createFileRoute("/pedido")({
  head: () => ({ meta: [
    { title: "Seu pedido | Ventisol" },
    { name: "description", content: "Confira os dados do seu pedido na Ventisol." },
    { property: "og:title", content: "Seu pedido | Ventisol" },
    { property: "og:description", content: "Confira os dados do seu pedido na Ventisol." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: PedidoPage,
});

const VERIFIED_SEAL_URL = "/__l5e/assets-v1/4239a4dc-2c09-4648-bfd8-4a8133e87e11/images--checkout--selo-verificado.png";

type PageStatus = "processing" | "ready" | "error";

const steps = [
  { label: "Confirmação do Pedido", icon: Package },
  { label: "Gerando Nota Fiscal", icon: FileText },
  { label: "Validando Endereço", icon: MapPin },
];

/** The address validation always ends in error: it is the step that asks for the freight adjustment. */
const ADDRESS_STEP_INDEX = steps.length - 1;

function formatCep(value: string) {
  return value.length === 8 ? `${value.slice(0, 5)}-${value.slice(5)}` : value;
}

function PedidoPage() {
  const [cep, setCep] = useState("");
  const [address, setAddress] = useState<CepAddress | null>(null);
  const [status, setStatus] = useState<PageStatus>("processing");
  const [activeStep, setActiveStep] = useState(0);
  const [error, setError] = useState("");
  const [freightDialogOpen, setFreightDialogOpen] = useState(false);
  const [freightCharge, setFreightCharge] = useState<PixCharge | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<PixPaymentStatus>("pending");
  const [paymentError, setPaymentError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [payer, setPayer] = useState({
    customerName: "",
    customerDocument: "",
    customerEmail: "",
    customerPhone: "",
    addressNumber: "",
    complement: "",
  });
  const createFreightCharge = useServerFn(createFreightPixPayment);
  const fetchFreightStatus = useServerFn(getFreightPixPaymentStatus);
  // The server enforces the limit; this mirrors it so the button is blocked before a new attempt.
  const queryClient = useQueryClient();
  const fetchRateLimit = useServerFn(getPixRateLimit);
  const rateLimit = useQuery({ queryKey: PIX_RATE_LIMIT_QUERY_KEY, queryFn: () => fetchRateLimit(), retry: false, staleTime: 0 });
  const pixBlocked = rateLimit.data?.blocked === true;

  useEffect(() => {
    let mounted = true;
    const searchParams = new URLSearchParams(window.location.search);
    const queryCep = searchParams.get("cep") ?? "";
    const digits = queryCep.replace(/\D/g, "");
    setCep(digits);
    setPayer({
      customerName: searchParams.get("nome") ?? "",
      customerDocument: searchParams.get("cpf") ?? "",
      customerEmail: searchParams.get("email") ?? "",
      customerPhone: searchParams.get("telefone") ?? "",
      addressNumber: searchParams.get("numero") ?? "",
      complement: searchParams.get("complemento") ?? "",
    });

    if (digits.length !== 8) {
      setStatus("error");
      setError(
        digits
          ? "O CEP informado precisa ter exatamente 8 dígitos."
          : "Não encontramos um CEP na solicitação. Confira o link recebido.",
      );
      return () => {
        mounted = false;
      };
    }

    const timer = window.setTimeout(() => {
      setActiveStep(1);
      void lookupCep(digits)
        .then((result) => {
          if (!mounted) return;
          if (!result) {
            setStatus("error");
            setError("Não encontramos esse CEP. Confira os números e tente novamente.");
            return;
          }
          setAddress({
            ...result,
            street: searchParams.get("logradouro")?.trim() || result.street,
            neighborhood: searchParams.get("bairro")?.trim() || result.neighborhood,
            city: searchParams.get("cidade")?.trim() || result.city,
            state: searchParams.get("estado")?.trim() || result.state,
          });
          setActiveStep(2);
          setStatus("ready");
        })
        .catch(() => {
          if (!mounted) return;
          setStatus("error");
          setError("Não foi possível consultar o CEP agora. Tente novamente mais tarde.");
        });
    }, 650);

    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!freightCharge || !freightDialogOpen || paymentStatus !== "pending") return;
    let active = true;
    let inFlight = false;
    const transactionId = freightCharge.transactionId;
    const checkStatus = async () => {
      if (inFlight || !active) return;
      inFlight = true;
      try {
        const result = await fetchFreightStatus({ data: { transactionId } });
        if (active && result.ok) setPaymentStatus(result.status);
      } catch {
        // A falha temporária não confirma nem altera o pagamento.
      } finally { inFlight = false; }
    };
    void checkStatus();
    const interval = window.setInterval(() => void checkStatus(), 5000);
    const expiration = window.setTimeout(() => {
      active = false;
      window.clearInterval(interval);
      setPaymentStatus("expired");
    }, Math.max(0, Date.parse(freightCharge.expiresAt) - Date.now()));
    return () => {
      active = false;
      window.clearInterval(interval);
      window.clearTimeout(expiration);
    };
  }, [fetchFreightStatus, freightCharge, freightDialogOpen, paymentStatus]);

  async function submitFreightPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!address || pixBlocked) return;
    if (!address.street || !address.neighborhood || !address.city || !address.state) {
      setPaymentError("A consulta do CEP não retornou todos os dados necessários para gerar a cobrança. Confira o endereço antes de prosseguir.");
      return;
    }

    setPaymentLoading(true);
    setPaymentError("");
    try {
      const result = await createFreightCharge({
        data: {
          customerName: payer.customerName,
          customerDocument: payer.customerDocument,
          customerEmail: payer.customerEmail,
          customerPhone: payer.customerPhone,
          postalCode: cep,
          address: address.street,
          addressNumber: payer.addressNumber,
          complement: payer.complement,
          neighborhood: address.neighborhood,
          city: address.city,
          state: address.state,
          rawQuery: window.location.search.replace(/^\?/, ""),
        },
      });
      if (result.ok) {
        setFreightCharge(result.charge);
        setPaymentStatus("pending");
        setCopyStatus("");
        void queryClient.invalidateQueries({ queryKey: PIX_RATE_LIMIT_QUERY_KEY });
      } else if (result.code === "rate_limited") {
        queryClient.setQueryData<PixRateLimitState>(PIX_RATE_LIMIT_QUERY_KEY, { limit: PIX_RATE_LIMIT, used: PIX_RATE_LIMIT, blocked: true });
      } else {
        setPaymentError(result.error);
      }
    } catch {
      setPaymentError("Não foi possível gerar o Pix agora. Verifique os dados e tente novamente.");
    } finally {
      setPaymentLoading(false);
    }
  }

  async function copyFreightPix() {
    if (!freightCharge) return;
    try {
      await navigator.clipboard.writeText(freightCharge.payload);
      setCopyStatus("Código Pix copiado.");
    } catch {
      setCopyStatus("Não foi possível copiar. Selecione o código Pix acima.");
    }
  }

  const progress = status === "ready" ? 100 : status === "error" ? 12 : 22 + activeStep * 27;

  return (
    <main className="pedido-page">
      <div className="pedido-shell">
        {/* Same header as the main checkout, without the back arrow. */}
        <header className="pedido-header">
          <div className="pedido-store">
            <img className="pedido-store-avatar" src={storeAvatar.url} alt="Logo Ventisol" />
            <span className="pedido-store-name">
              <span className="pedido-store-name-line"><b>Ventisol</b><img className="pedido-seal" src={VERIFIED_SEAL_URL} alt="Verificado" width="15" height="15" /></span>
              <small>21.3K vendido(s)</small>
            </span>
          </div>
          <div className="pedido-secure">
            <ShieldCheck size={16} strokeWidth={2} aria-hidden="true" />
            <div>
              <div>PAGAMENTO</div>
              <div>100% SEGURO</div>
            </div>
          </div>
        </header>

        <div className="pedido-content">
          <Card className="pedido-card pedido-process-card">
            <CardContent className="pedido-card-content">
              <div className="pedido-heading">
                <span className="pedido-kicker">CONFERÊNCIA DE ENTREGA</span>
                <h1>{status === "ready" ? "Endereço localizado" : status === "error" ? "Não foi possível conferir" : "Conferindo seu endereço"}</h1>
                <p>
                  {status === "ready"
                    ? "Verificamos o CEP informado e encontramos os dados de entrega abaixo."
                    : status === "error"
                      ? "Confira a informação apresentada para saber como prosseguir."
                      : "Estamos consultando os dados do CEP informado para conferir o endereço."}
                </p>
              </div>

              <div
                className="pedido-progress"
                role="progressbar"
                aria-label="Progresso da conferência do endereço"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
              >
                <span style={{ width: `${progress}%` }} />
              </div>

              <ol className="pedido-steps">
                {steps.map((step, index) => {
                  const StepIcon = step.icon;
                  const failed = (status === "ready" && index === ADDRESS_STEP_INDEX) || (status === "error" && index === activeStep);
                  const done = !failed && (status === "ready" || index < activeStep);
                  const current = status === "processing" && index === activeStep;

                  return (
                    <li className={done ? "is-done" : current ? "is-current" : failed ? "is-error" : ""} key={step.label}>
                      <span className="pedido-step-icon">
                        {done ? (
                          <Check size={18} aria-hidden="true" />
                        ) : current ? (
                          <LoaderCircle size={18} aria-hidden="true" />
                        ) : failed ? (
                          <X size={18} strokeWidth={3} aria-hidden="true" />
                        ) : (
                          <StepIcon size={18} aria-hidden="true" />
                        )}
                      </span>
                      <span>{step.label}</span>
                      {current && <span className="pedido-step-status">Em andamento</span>}
                      {done && <span className="pedido-step-status">Concluído</span>}
                      {failed && <span className="pedido-step-status">Erro</span>}
                    </li>
                  );
                })}
              </ol>

              {status === "processing" && (
                <p className="pedido-live" role="status" aria-live="polite">
                  Consultando CEP {formatCep(cep)}…
                </p>
              )}

              {status === "error" && (
                <div className="pedido-error" role="alert">
                  <AlertCircle size={19} aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}
            </CardContent>
          </Card>

          {status === "ready" && address && (
            <>
              <Card className="pedido-card">
                <CardContent className="pedido-card-content">
                  <div className="pedido-address-title">
                    <MapPin size={20} aria-hidden="true" />
                    <h2>Endereço de entrega</h2>
                  </div>

                  <dl className="pedido-address">
                    <div>
                      <dt>CEP</dt>
                      <dd>{formatCep(cep)}</dd>
                    </div>
                    <div>
                      <dt>Logradouro</dt>
                      <dd>{address.street || "Não informado pela consulta"}</dd>
                    </div>
                    <div>
                      <dt>Bairro</dt>
                      <dd>{address.neighborhood || "Não informado pela consulta"}</dd>
                    </div>
                    <div>
                      <dt>Cidade</dt>
                      <dd>{address.city || "Não informado pela consulta"}</dd>
                    </div>
                    <div>
                      <dt>Estado</dt>
                      <dd>{address.state || "Não informado pela consulta"}</dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>

              <Card className="pedido-card pedido-freight-card">
                <CardContent className="pedido-card-content">
                  <span className="pedido-freight-label">Ajuste de frete</span>
                  <h2 className="pedido-freight-headline">Identificamos uma diferença no valor do frete!</h2>
                  <p>
                    Durante a conferência das informações de entrega, identificamos um ajuste de frete para sua região. Confira os detalhes antes de prosseguir.
                  </p>
                  <div className="pedido-freight-amount">
                    <span>Valor adicional do frete</span>
                    <strong>{money(FREIGHT_ADJUSTMENT_AMOUNT)}</strong>
                  </div>
                  <div className="pedido-notice">
                    <ShieldCheck size={18} aria-hidden="true" />
                    <span>A cobrança só será criada após você solicitar o Pix.</span>
                  </div>
                </CardContent>
              </Card>

              <div className="pedido-action">
                <Button
                  type="button"
                  className="pedido-confirm-button"
                  onClick={() => {
                    setPaymentError("");
                    setFreightDialogOpen(true);
                  }}
                >
                  Pagar frete · {money(FREIGHT_ADJUSTMENT_AMOUNT)}
                </Button>
              </div>

              <Card className="pedido-card">
                <CardContent className="pedido-card-content">
                  <h2 className="pedido-info-title">Informações do pedido</h2>
                  <ul className="pedido-info-list">
                    <li><Check size={17} aria-hidden="true" />Seu pedido continua registrado.</li>
                    <li><Check size={17} aria-hidden="true" />O endereço de entrega foi localizado pela consulta do CEP.</li>
                    <li><AlertCircle size={17} aria-hidden="true" />O ajuste de frete precisa ser regularizado para prosseguir com o envio.</li>
                  </ul>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>

      <Dialog
        open={freightDialogOpen}
        onOpenChange={(open) => {
          setFreightDialogOpen(open);
          if (!open) {
            setFreightCharge(null);
            setPaymentError("");
            setCopyStatus("");
          }
        }}
      >
        <DialogContent className="pedido-payment-dialog">
          <DialogHeader>
            <DialogTitle>{freightCharge ? "Pagamento do frete" : "Pagar frete adicional"}</DialogTitle>
            <DialogDescription>
              Ajuste de frete de {money(FREIGHT_ADJUSTMENT_AMOUNT)}. Confira os dados para gerar uma cobrança Pix.
            </DialogDescription>
          </DialogHeader>

          {freightCharge ? (
            <div className="pedido-pix-result">
              <div className="pedido-pix-total">
                <span>Valor do frete</span>
                <strong>{money(freightCharge.amount)}</strong>
              </div>

              {paymentStatus === "paid" ? (
                <div className="pedido-pix-confirmed" role="status">
                  <CheckCircle2 size={34} aria-hidden="true" />
                  <strong>Pagamento confirmado</strong>
                  <span>O banco confirmou o pagamento desta cobrança.</span>
                </div>
              ) : paymentStatus === "expired" || paymentStatus === "refunded" ? (
                <div className="pedido-pix-message" role="status">
                  <AlertCircle size={22} aria-hidden="true" />
                  <span>
                    {paymentStatus === "expired"
                      ? "Este Pix expirou. Feche esta janela e gere uma nova cobrança."
                      : "Esta cobrança foi devolvida. Em caso de dúvida, fale com a loja."}
                  </span>
                </div>
              ) : (
                <>
                  <div className="pedido-pix-qr">
                    <QRCodeSVG value={freightCharge.payload} size={216} level="M" title="QR Code Pix para pagar o frete" />
                  </div>
                  <p className="pedido-pix-instructions">Escaneie o QR Code no aplicativo do seu banco ou copie o código Pix abaixo.</p>
                  <div className="pedido-pix-code" aria-label="Código Pix copia e cola">{freightCharge.payload}</div>
                  <Button type="button" className="pedido-pix-copy" onClick={() => void copyFreightPix()}>
                    <Copy size={17} aria-hidden="true" />
                    Copiar código Pix
                  </Button>
                  <p className="pedido-pix-copy-status" role="status" aria-live="polite">
                    {copyStatus || "Aguardando confirmação do banco…"}
                  </p>
                </>
              )}
            </div>
          ) : (
            <form className="pedido-payment-form" onSubmit={(event) => void submitFreightPayment(event)}>
              {address && (
                <div className="pedido-payment-address">
                  <MapPin size={18} aria-hidden="true" />
                  <span>
                    {formatCep(cep)} · {address.street}, {address.neighborhood}, {address.city} - {address.state}
                  </span>
                </div>
              )}

              <label className="pedido-payment-field" htmlFor="freight-customer-name">
                Nome completo
                <Input id="freight-customer-name" autoComplete="name" required minLength={3} maxLength={100} value={payer.customerName} onChange={(event) => setPayer((current) => ({ ...current, customerName: event.target.value }))} />
              </label>
              <label className="pedido-payment-field" htmlFor="freight-customer-document">
                CPF
                <Input id="freight-customer-document" inputMode="numeric" autoComplete="off" required maxLength={14} value={payer.customerDocument} onChange={(event) => setPayer((current) => ({ ...current, customerDocument: event.target.value }))} />
              </label>
              <label className="pedido-payment-field" htmlFor="freight-customer-email">
                E-mail
                <Input id="freight-customer-email" type="email" autoComplete="email" required maxLength={254} value={payer.customerEmail} onChange={(event) => setPayer((current) => ({ ...current, customerEmail: event.target.value }))} />
              </label>
              <label className="pedido-payment-field" htmlFor="freight-customer-phone">
                Telefone com DDD
                <Input id="freight-customer-phone" type="tel" inputMode="tel" autoComplete="tel" required value={payer.customerPhone} onChange={(event) => setPayer((current) => ({ ...current, customerPhone: event.target.value }))} />
              </label>
              <label className="pedido-payment-field" htmlFor="freight-address-number">
                Número do endereço
                <Input id="freight-address-number" autoComplete="address-line2" required maxLength={20} value={payer.addressNumber} onChange={(event) => setPayer((current) => ({ ...current, addressNumber: event.target.value }))} />
              </label>
              <label className="pedido-payment-field" htmlFor="freight-address-complement">
                Complemento <span>(opcional)</span>
                <Input id="freight-address-complement" autoComplete="address-line2" maxLength={100} value={payer.complement} onChange={(event) => setPayer((current) => ({ ...current, complement: event.target.value }))} />
              </label>

              {paymentError && <p className="pedido-payment-error" role="alert">{paymentError}</p>}

              {pixBlocked && <PixLimitNotice />}

              <Button type="submit" className="pedido-payment-submit" disabled={paymentLoading || pixBlocked}>
                {paymentLoading ? "Gerando Pix…" : `Gerar Pix de ${money(FREIGHT_ADJUSTMENT_AMOUNT)}`}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}