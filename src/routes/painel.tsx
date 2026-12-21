import { useState, type FormEvent } from "react";
import { createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, CreditCard, LockKeyhole, LogOut, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { activatePaymentGateway, getGatewayPanel, loginGatewayPanel, logoutGatewayPanel } from "@/lib/gateway-panel.functions";
import { cn } from "@/lib/utils";
import type { CheckoutKey, PaymentGateway } from "@/lib/payment-gateways";

const PANEL_KEY = ["gateway-panel"];
export const Route = createFileRoute("/painel")({
  head: () => ({ meta: [
    { title: "Painel de gateways | ASX Capacetes" },
    { name: "description", content: "Painel privado de configuração dos pagamentos ASX Capacetes." },
    { name: "robots", content: "noindex, nofollow" },
    { property: "og:title", content: "Painel de gateways | ASX Capacetes" },
    { property: "og:description", content: "Administração privada dos gateways de pagamento." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: GatewayPanel,
  errorComponent: PanelError,
});
function PanelError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return <main className="min-h-screen bg-background p-8 text-foreground"><h1 className="text-xl font-semibold">Não foi possível abrir o painel</h1><Button className="mt-4" onClick={() => { void router.invalidate(); reset(); }}>Tentar novamente</Button></main>;
}
function GatewayPanel() {
  const queryClient = useQueryClient();
  const fetchPanel = useServerFn(getGatewayPanel);
  const login = useServerFn(loginGatewayPanel);
  const logout = useServerFn(logoutGatewayPanel);
  const activate = useServerFn(activatePaymentGateway);
  const panel = useQuery({ queryKey: PANEL_KEY, queryFn: () => fetchPanel(), retry: false, staleTime: 0, gcTime: 0 });
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: PANEL_KEY });
  const signIn = useMutation({ mutationFn: login, retry: false, onSuccess: async (result) => {
    setPassword(""); setNotice(result.ok ? "" : "Senha incorreta. Tente novamente.");
    if (result.ok) await refresh();
  } });
  const signOut = useMutation({ mutationFn: logout, retry: false, onSuccess: async () => {
    queryClient.setQueryData(PANEL_KEY, { unlocked: false, configured: true }); setNotice(""); await refresh();
  } });
  const switchGateway = useMutation({ mutationFn: (input: { data: { checkout: CheckoutKey; gateway: PaymentGateway } }) => activate(input), retry: false, onSuccess: async (_result, variables) => {
    setNotice(`${variables.data.gateway === "pagap" ? "Pagap" : "Duttyfy"} ativada para ${variables.data.checkout === "order" ? "o checkout principal" : "o frete do /pedido"}.`);
    await refresh();
  }, onError: () => { void refresh(); } });
  const error = signIn.error || signOut.error || switchGateway.error || panel.error;
  const busy = signIn.isPending || signOut.isPending || switchGateway.isPending;
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!busy) signIn.mutate({ data: { password } }); }
  const state = panel.data;
  return <main className="min-h-screen bg-muted/40 text-foreground">
    <header className="border-b border-border bg-card"><div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-5">
      <div><p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">ASX Capacetes</p><p className="mt-1 font-semibold">Central de pagamentos</p></div>
      {state?.unlocked ? <Button variant="outline" disabled={busy} onClick={() => signOut.mutate({})}><LogOut />Sair</Button> : <LockKeyhole className="size-5 text-muted-foreground" aria-hidden="true" />}
    </div></header>
    <div className="mx-auto max-w-5xl px-5 py-10 sm:py-14">
      {panel.isPending ? <p role="status" className="text-muted-foreground">Carregando painel…</p> : !state?.unlocked ? <section className="mx-auto max-w-md rounded-2xl border border-border bg-card p-7 shadow-sm">
        <LockKeyhole className="mb-5 size-8" aria-hidden="true" /><h1 className="text-2xl font-semibold tracking-tight">Acesso ao painel</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Informe sua senha para gerenciar os gateways de pagamento da loja.</p>
        <form onSubmit={submit} className="mt-6 space-y-4"><label className="block text-sm font-medium" htmlFor="panel-password">Senha do painel</label>
          <Input id="panel-password" type="password" autoComplete="current-password" maxLength={256} required value={password} onChange={(event) => setPassword(event.target.value)} />
          <Button className="w-full" disabled={busy || !state?.configured}>{signIn.isPending ? "Entrando…" : "Entrar no painel"}<ArrowRight /></Button>
        </form>{state && !state.configured && <p className="mt-4 text-sm text-destructive">A senha do painel ainda não foi configurada.</p>}
      </section> : <>
        <div className="mb-8"><p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Configuração de vendas</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Gateways de pagamento</h1><p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">Escolha quem gera o Pix em cada página. A troca vale para novas cobranças; Pix já gerados continuam no gateway original.</p></div>
        <div className="grid gap-5 md:grid-cols-2">{(["order", "freight"] as const).map((checkout) => <section key={checkout} aria-label={checkout === "order" ? "Checkout principal" : "Frete do pedido"} className="rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="mb-6 flex items-center gap-3"><div className="rounded-xl bg-muted p-3"><CreditCard className="size-5" aria-hidden="true" /></div><div><h2 className="font-semibold">{checkout === "order" ? "Checkout principal" : "Frete do pedido"}</h2><p className="mt-1 text-xs text-muted-foreground">{checkout === "order" ? "/ e /asx" : "/pedido"}</p></div></div>
          <div className="space-y-3">{(["pagap", "duttyfy"] as const).map((gateway) => <GatewayOption key={gateway} gateway={gateway} checkout={checkout} active={state.settings[checkout] === gateway} available={state.availability[gateway]} busy={busy} onActivate={() => { setNotice(""); switchGateway.mutate({ data: { checkout, gateway } }); }} />)}</div>
        </section>)}</div>
        <div className="mt-6 flex items-start gap-3 rounded-xl border border-border bg-card p-5"><ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" /><p className="text-sm leading-relaxed text-muted-foreground">Credenciais protegidas. Nenhuma chave é exibida neste painel. A seleção de cada página é salva na loja e aplicada sem alterar a outra página.</p></div>
      </>}
      {notice && <p role="status" className="mt-5 rounded-lg border border-border bg-card p-4 text-sm">{notice}</p>}
      {error && <p role="alert" className="mt-5 text-sm text-destructive">{error instanceof Error ? error.message : "Não foi possível concluir. Tente novamente."}</p>}
    </div>
  </main>;
}
interface GatewayOptionProps { gateway: PaymentGateway; checkout: CheckoutKey; active: boolean; available: boolean; busy: boolean; onActivate: () => void }
function GatewayOption({ gateway, checkout, active, available, busy, onActivate }: GatewayOptionProps) {
  const name = gateway === "pagap" ? "Pagap" : "Duttyfy";
  return <div className={cn("rounded-xl border p-4", active ? "border-primary bg-primary/5" : "border-border bg-background")}>
    <div className="flex items-center justify-between gap-3"><h3 className="font-semibold">{name}</h3>{active && <span className="inline-flex items-center gap-1 text-xs font-semibold"><Check className="size-3.5" />Ativo</span>}</div>
    <p className="mt-2 text-xs text-muted-foreground">{available ? "Credencial cadastrada · Pix" : "Aguardando credencial"}</p>
    <Button variant={active ? "secondary" : "outline"} className="mt-4 w-full" disabled={active || !available || busy} aria-label={`Ativar ${name} no ${checkout === "order" ? "checkout principal" : "frete do pedido"}`} onClick={onActivate}>{active ? "Gateway ativo" : busy ? "Salvando…" : "Ativar vendas neste gateway"}</Button>
  </div>;
}
