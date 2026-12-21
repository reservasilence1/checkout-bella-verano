# Import roadmap
- [x] Adaptar o visual da tela de pagamento ao anexo e verificar no computador e celular, sem alterar cobranças.
- [x] Exibir e verificar QR Code demonstrativo sem cobrança na tela de pagamento.
- [x] Gerar e consultar uma cobrança PIX real autorizada de R$ 67,90 — transação `txn_78affb65-2590` criada e pendente.
- [x] Recreate the supplied storefront, product gallery, store browsing, cart, coupons, help, and checkout interface.
- [x] Verify desktop and phone visible sections and primary controls; source-hidden protection control remains unverified.
- [x] Enable live Pagap PIX charges, real QR/copy, expiration, pending-status polling, duplicate-submit protection, and session restoration; verify on desktop and phone.
- [x] Diagnosticar e corrigir a falha de geração de Pix mostrada na captura de 09/12/2026 — validações da tela e do servidor alinhadas; campo inválido destacado antes de qualquer chamada à Pagap; fluxo válido e testes automatizados verificados sem criar nova cobrança.
- [ ] Verify confirmation after an actual completed PIX transfer — blocked: the real charges created remain pending; the paid-state presentation is covered by an automated test.
- [ ] Restore order persistence, tracking, and the post-payment page — blocked: original order backend and post-payment page were not supplied.
- [ ] Import existing orders — blocked: no data export supplied.

# Painel de gateways
- [ ] Criar /painel com acesso somente por senha e saída segura.
- [ ] Salvar seleção independente do gateway do checkout e do frete /pedido na Lovable Cloud.
- [ ] Exibir Pagap conectada e Duttyfy aguardando integração, sem permitir ativação incompleta.
- [ ] Verificar proteção, persistência e telas do painel sem gerar cobranças.
- [ ] Integrar Duttyfy e verificar com respostas simuladas — documentação recebida e credencial salva com segurança.
- [ ] Confirmar pagamento real na Duttyfy — aguarda autorização e pagamento de um teste real.
- [ ] Incluir contrato Duttyfy: centavos, consulta a cada 5 segundos, vínculo permanente da cobrança ao gateway e parâmetros da URL completos.
- [x] Manter criação sem repetição automática enquanto a Duttyfy não garantir ausência de duplicidade — confirmado pelo proprietário.
