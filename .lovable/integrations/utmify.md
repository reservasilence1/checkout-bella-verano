# UTMify: pedidos e estados confirmados

## Fluxo existente reforçado

- `src/routes/index.tsx`: botões de identificação/entrega e geração do Pix; captura os 11 parâmetros de campanha e mantém cópia em localStorage, sessão e cookies. A cópia canônica fica no pedido, não no navegador.
- `src/lib/pix-payment.functions.ts`: resolve o gateway configurado e usa o catálogo do servidor. Não há criação repetida automática de cobrança.
- `src/lib/utmify-order.server.ts`: salva o pedido e suas campanhas antes de solicitar a cobrança; o registro do gateway referencia o UUID do pedido, mesmo se a atualização do identificador de transação falhar.
- `src/lib/utmify-delivery.server.ts`: salva eventos e usa uma reserva atômica por pedido antes de enviar; registra HTTP e falhas sem respostas que possam conter dados pessoais.
- `src/lib/utmify.server.ts`: recebe somente estados verificados por funções do servidor.
- `src/lib/pagap-webhook.server.ts` e `src/lib/pagap-webhook-auth.server.ts`: verificam HMAC-SHA256 sobre timestamp e corpo cru, aceitando diferença máxima de 300 segundos; salvam recibos mínimos e iniciam a conferência fora da requisição de aviso.
- `src/lib/pix-reconciliation.server.ts`: consulta o gateway original, confirma o estado e usa o pedido salvo para reportar.
- `src/lib/workflows/utmify-delivery/index.ts`: reenvio durável, 12 tentativas com espera exponencial inicial de 30 segundos.
- `src/lib/workflows/pagap-webhook/index.ts`: verificação independente do navegador de cada aviso assinado.
- `src/lib/workflows/pix-sales-catch-up/index.ts`: recuperação por hora, até 200 pedidos alternados pela última conferência, sem a antiga janela de três horas; até 20 recibos pendentes por execução.

## Lovable Cloud

- `utmify_orders`: dados reais do comprador, produtos, valores e UTMs no `order_payload`; estado confirmado, datas, reserva de envio e última consulta ao provedor.
- `payment_gateway_charges.utmify_order_id`: vínculo com o pedido e com o gateway que criou o Pix.
- `utmify_order_events`: um registro por pedido/status, snapshot do envio, tentativas, HTTP, erro e data de sucesso.
- `pagap_webhook_receipts`: identificador da transação, evento, data de pagamento assinada e estado de processamento; não armazena o corpo com dados pessoais.
- RLS ativa e funções de entrega executáveis apenas pelo servidor (`service_role`). Nenhum visitante pode marcar o pedido como pago.

## Secretos já presentes

`UTMIFY_API_TOKEN`, `PAGAP_WEBHOOK_SECRET`, credenciais gerenciadas Pagap e chaves gerenciadas Lovable. Nunca copiar valores para código ou logs.

## Cadastro do aviso Pagap

Após publicar, cadastrar em **Chaves de API → webhooks**:

`https://checkout.lojaventsol.shop/api/public/pagap-webhook`

Eventos: `paid` e `refunded` (opcionalmente `pending`); assinatura ligada. O segredo de assinatura escolhido na Pagap precisa ser o mesmo salvo como `PAGAP_WEBHOOK_SECRET`, atualizado por formulário seguro. O valor já salvo não pode ser recuperado; copiar o valor da Pagap ou escolher um novo lá e informar no formulário seguro. A URL anterior `/api/pagap-webhook` continua disponível, com o mesmo contrato de assinatura.

## Contratos reais e limites

- A Pagap documenta `pending`, `paid`, `expired` e `refunded`; não documenta `refused` ou `chargedback` separados, nem cartão neste endpoint. Não inferir esses eventos nem converter expiração em recusa. O armazenamento e o contrato UTMify aceitam os cinco estados, mas só estados documentados/confirmados do gateway disparam eventos.
- O checkout mantém cartão indisponível; nenhum fluxo de cartão novo foi criado.
- A consulta Pagap não retorna taxa ou valor líquido. A integração reporta total bruto e usa a convenção UTMify de comissão do vendedor igual ao bruto quando não informada; `gatewayFeeInCents: 0` não representa uma taxa efetiva verificada da Pagap. Valores líquidos reais aguardam dados de liquidação do provedor.
- Datas ausentes do provedor ficam nulas, nunca são substituídas por um horário inventado.
- A reserva evita envios simultâneos. Uma falha depois de a UTMify receber e antes de registrar o sucesso pode causar repetição HTTP com o mesmo orderId/status; não há alegação de entrega exatamente uma vez entre dois serviços.
- Filas grandes são alternadas, não truncadas definitivamente; 200 pedidos/hora não é garantia de reconciliação instantânea em tráfego superior a isso.
- A integração não guarda dados de cartão.

## Verificações nesta alteração

110 testes automatizados passaram com respostas externas simuladas, incluindo persistência pré-cobrança, campanhas originais, valores, reenvio, reserva concorrente, assinatura válida/inválida, replay e reembolso confirmado.

A revisão independente não apontou defeitos críticos ou altos. Os testes SQL em PostgreSQL temporário não puderam executar por falta de arquivos de suporte do pacote local; nenhum dado real foi usado nesses testes.

O navegador verificou captura dos 11 parâmetros, permanência entre identificação e entrega, retorno sem UTMs mesmo sem cookies/sessão e recusa HTTP 401 sem assinatura. Nenhum Pix foi criado ou pago para testar. O pixel externo apresentou falha de rede no ambiente de teste; isso não valida o recebimento de eventos do pixel.

Uma consulta real à Pagap confirmou a venda de R$ 129,61 como paga. O proprietário confirmou anteriormente as vendas de R$ 129,61 e R$ 159,51 no painel UTMify; isso valida o fluxo anterior, não prova a entrega da nova versão. O teste real ponta a ponta do novo webhook aguarda publicação, segredo correspondente e cadastro do aviso na Pagap.

Fontes: https://pagap.com.br/llms-full.txt e https://docs.utmify.com.br/envio-de-vendas.md
