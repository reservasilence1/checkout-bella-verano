function StepCheck() {
  return <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;
}

export function PaymentSteps() {
  return (
    <section aria-label="Etapas do checkout" className="ttc-card pad">
      <div className="ttc-steps">
        <div className="ttc-step"><i className="line done" aria-hidden="true" /><div className="ttc-dot on"><StepCheck /></div><span>Identificação</span></div>
        <div className="ttc-step"><i className="line done" aria-hidden="true" /><div className="ttc-dot on"><StepCheck /></div><span>Entrega</span></div>
        <div className="ttc-step" aria-current="step"><div className="ttc-dot on">3</div><span className="on">Pagamento</span></div>
      </div>
    </section>
  );
}
