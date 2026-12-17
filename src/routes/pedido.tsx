import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AlertCircle, Check, LoaderCircle, LockKeyhole, MapPin, Package, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import storeAvatar from "@/assets/uploads/40235.png";
import { lookupCep, type CepAddress } from "@/lib/cep";

export const Route = createFileRoute("/pedido")({
  component: PedidoPage,
});

type PageStatus = "processing" | "ready" | "error";

const steps = [
  { label: "Lendo o CEP informado", icon: Package },
  { label: "Consultando o endereço", icon: MapPin },
  { label: "Conferindo os dados de entrega", icon: ShieldCheck },
];

function formatCep(value: string) {
  return value.length === 8 ? `${value.slice(0, 5)}-${value.slice(5)}` : value;
}

function PedidoPage() {
  const [cep, setCep] = useState("");
  const [address, setAddress] = useState<CepAddress | null>(null);
  const [status, setStatus] = useState<PageStatus>("processing");
  const [activeStep, setActiveStep] = useState(0);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    let mounted = true;
    const queryCep = new URLSearchParams(window.location.search).get("cep") ?? "";
    const digits = queryCep.replace(/\D/g, "");
    setCep(digits);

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
          setAddress(result);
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

  const progress = status === "ready" ? 100 : status === "error" ? 12 : 22 + activeStep * 27;

  return (
    <main className="pedido-page">
      <div className="pedido-shell">
        <header className="pedido-header">
          <div className="pedido-store">
            <img src={storeAvatar} alt="Logo NR Capacetes" />
            <span>
              <strong>NR Capacetes</strong>
              <small>21.3K vendido(s)</small>
            </span>
          </div>
          <div className="pedido-secure">
            <LockKeyhole size={16} aria-hidden="true" />
            <span>PAGAMENTO 100% SEGURO</span>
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
                  const done = status === "ready" || index < activeStep;
                  const current = status === "processing" && index === activeStep;
                  const failed = status === "error" && index === activeStep;

                  return (
                    <li className={done ? "is-done" : current ? "is-current" : failed ? "is-error" : ""} key={step.label}>
                      <span className="pedido-step-icon">
                        {done ? (
                          <Check size={18} aria-hidden="true" />
                        ) : current ? (
                          <LoaderCircle size={18} aria-hidden="true" />
                        ) : failed ? (
                          <AlertCircle size={18} aria-hidden="true" />
                        ) : (
                          <StepIcon size={18} aria-hidden="true" />
                        )}
                      </span>
                      <span>{step.label}</span>
                      {current && <span className="pedido-step-status">Em andamento</span>}
                      {done && <span className="pedido-step-status">Concluído</span>}
                      {failed && <span className="pedido-step-status">Atenção</span>}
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
                  <h2>Não foi possível calcular uma diferença</h2>
                  <p>
                    O endereço foi localizado, mas esta página ainda não está conectada ao cálculo de frete do pedido.
                    Por isso, não podemos confirmar um valor adicional nem gerar uma cobrança.
                  </p>
                  <div className="pedido-notice">
                    <ShieldCheck size={18} aria-hidden="true" />
                    <span>Nenhum valor adicional foi cobrado nesta conferência.</span>
                  </div>
                </CardContent>
              </Card>

              <Card className="pedido-card">
                <CardContent className="pedido-card-content">
                  <h2 className="pedido-info-title">Informações do pedido</h2>
                  <ul className="pedido-info-list">
                    <li><Check size={17} aria-hidden="true" />O endereço foi localizado pela consulta do CEP.</li>
                    <li><Check size={17} aria-hidden="true" />Confira os dados antes de prosseguir com a entrega.</li>
                    <li><AlertCircle size={17} aria-hidden="true" />O cálculo do frete ainda precisa ser conectado ao pedido.</li>
                  </ul>
                </CardContent>
              </Card>

              <div className="pedido-action">
                {confirmed ? (
                  <p className="pedido-confirmed" role="status">
                    <Check size={18} aria-hidden="true" />
                    Endereço confirmado nesta tela.
                  </p>
                ) : (
                  <Button
                    type="button"
                    className="pedido-confirm-button"
                    onClick={() => setConfirmed(true)}
                  >
                    Confirmar endereço
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}