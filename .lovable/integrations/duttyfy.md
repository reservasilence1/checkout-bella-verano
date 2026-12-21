# Contrato Duttyfy Pix

Fonte: documentação fornecida pelo proprietário em 21/12/2026. A especificação completa PIX_DUTTYFY_MCP.md ainda não foi fornecida.

- Endpoint e credencial são uma URL HTTPS completa gerada no painel Duttyfy, armazenada exclusivamente em DUTTYFY_PIX_URL_ENCRYPTED. Nunca copiar para código, respostas, logs ou arquivos de documentação.
- POST na URL, Content-Type application/json, sem Authorization ou credencial em cabeçalhos.
- amount e item.price são inteiros em centavos. amount >= 100; item.quantity >= 1.
- customer: name, document (11 ou 14 dígitos), email e phone (10 ou 11 dígitos com DDD).
- paymentMethod: PIX. utm: query string completa da página, sem o ? inicial e sem filtrar parâmetros.
- POST retorna pixCode (EMV), transactionId (UUID), status PENDING. Registrar a transação antes de retornar ao cliente; QR gerado do pixCode, nunca de pixCodeBase64.
- GET na mesma URL com transactionId codificado. Resposta PENDING ou COMPLETED com paidAt ISO.
- POST timeout 15 segundos; GET timeout 10 segundos. Consulta no mínimo a cada 5 segundos. Sessão de pagamento 15 minutos.
- Atualização de status condicional, sem substituir o registro inteiro.
- Sem repetição automática de POST: proprietário confirmou que não conhece garantia de idempotência. Uma falha de rede ou 5xx pode ter criado uma cobrança.
- HTTP 401 requer nova URL gerada pelo proprietário no painel Duttyfy.
