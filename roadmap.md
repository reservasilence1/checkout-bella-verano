# Import roadmap
- [x] Adaptar o visual da tela de pagamento ao anexo e verificar no computador e celular, sem alterar cobranças.
- [x] Exibir e verificar QR Code demonstrativo sem cobrança na tela de pagamento.
- [x] Gerar e consultar uma cobrança PIX real autorizada de R$ 67,90 — transação `txn_78affb65-2590` criada e pendente.
- [x] Recreate the supplied storefront, product gallery, store browsing, cart, coupons, help, and checkout interface.
- [x] Verify desktop and phone visible sections and primary controls; source-hidden protection control remains unverified.
- [x] Enable live Pagap PIX charges, real QR/copy, expiration, pending-status polling, duplicate-submit protection, and session restoration; verify on desktop and phone.
- [x] Diagnosticar e corrigir a falha de geração de Pix mostrada na captura de 09/12/2026 — validações da tela e do servidor alinhadas; campo inválido destacado antes de qualquer chamada à Pagap; fluxo válido e testes automatizados verificados sem criar nova cobrança.
- [ ] Verify confirmation after an actual completed PIX transfer — blocked: the real charges created remain pending; the paid-state presentation is covered by an automated test.
- [x] Guardar as campanhas de cada cobrança e disponibilizar a página /pedido.
- [ ] Import existing orders — blocked: no data export supplied.

# Painel de gateways
- [x] Criar /painel com acesso somente por senha e saída segura.
- [x] Salvar seleção independente do gateway do checkout e do frete /pedido na Lovable Cloud.
- [x] Exibir Pagap e Duttyfy com credenciais cadastradas, bloqueando gateways sem configuração.
- [x] Verificar proteção, persistência e telas do painel sem gerar cobranças.
- [x] Integrar Duttyfy e verificar com respostas simuladas — documentação recebida e credencial salva com segurança.
- [ ] Confirmar pagamento real na Duttyfy — aguarda autorização e pagamento de um teste real.
- [x] Incluir contrato Duttyfy: centavos, consulta a cada 5 segundos, vínculo permanente da cobrança ao gateway e parâmetros da URL completos.
- [x] Manter criação sem repetição automática enquanto a Duttyfy não garantir ausência de duplicidade — confirmado pelo proprietário.

# Novo catálogo
- [x] Associar as seis fotos enviadas ao ventilador e aos quatro adicionais.
- [x] Substituir catálogo, seleção e resumo; rejeitar produtos antigos.
- [x] Verificar seleção, fotos e proteção de valores no computador e celular.
- [x] Configurar preços informados das duas versões e dos quatro adicionais.

# Troca dos adicionais
- [x] Cadastrar Mondial, piscina, caixa térmica e lavadora Vonder com preços e fotos na sequência enviada.
- [x] Verificar seleção, totais e recusa dos adicionais substituídos, sem gerar cobranças.

# Climatizador Ventisol
- [x] Substituir o produto principal com voltagens 127V/220V, preço e fotos enviados.
- [x] Verificar parâmetros, troca de fotos e totais sem gerar cobranças.

# Produtos recebidos pela loja
- [x] Cadastrar IDs 4000–4001, 5000–5003 e 2000–2003, com fotos e preços do documento, e aceitar o parâmetro `itens` com validação no checkout e no pagamento.
- [x] Verificar o carrinho de exemplo (R$ 179,39), fotos e recusa de IDs/tamanhos inválidos no computador e celular, sem gerar cobranças.

# Rastreamento de vendas
- [x] Diagnosticar vendas pagas sem registro na UTMify e reenviar a venda `txn_84ae19f9-fcca`.
- [x] Criar conferência automática por hora das vendas pagas não registradas.
- [ ] Receber o aviso de pagamento da Pagap no site — aguarda o proprietário cadastrar o endereço de aviso na conta Pagap.

# Integração UTMify completa
- [x] Persistir pedido e campanhas antes da cobrança; vincular o gateway sem outro fluxo de pagamento.
- [x] Registrar mudanças confirmadas, envio por status, trava de concorrência e reenvio durável.
- [x] Manter webhook autenticado e conferência por hora independente do navegador.
- [x] Testar persistência de campanhas, confirmações, repetição e falhas; documentar limitações reais.

- [x] Orientar onde cadastrar o aviso na Pagap — instruções oficiais: Chaves de API → webhooks; eventos paid/refunded com assinatura ligada.

- [ ] Validar aviso real da nova integração — aguarda publicação, cadastro na Pagap e segredo de assinatura correspondente em formulário seguro.
- [ ] Informar valores líquidos reais — aguarda demonstrativo de taxas da Pagap; a consulta retorna apenas valor bruto.
