# Domínio financeiro operacional

O módulo financeiro do CORE cobre contas a pagar/receber, liquidações N:N, ledger de caixa/banco, transferências, conciliação manual e indicadores gerenciais. Não inclui contabilidade formal, SPED nem emissão fiscal.

## Entidades

- **FinanceAccount** — conta financeira (BANK, CASH, WALLET, OTHER) com saldo materializado.
- **FinanceCategory / CostCenter** — classificação gerencial.
- **Payable / Receivable** — títulos com parcelas, valores original/aberto/liquidado e `recognitionKey` único.
- **FinanceSettlement + SettlementAllocation** — liquidação com alocação N:N a títulos; suporte a adiantamento (valor não alocado).
- **FinanceMovement** — ledger imutável; toda variação de saldo exige movimento.
- **FinanceTransfer** — transferência atômica (OUT + IN).
- **BankStatementLine / Match** — conciliação manual.
- **ProcessedEvent** — registro de idempotência de consumidores.

## Política de reconhecimento

| Origem | Evento | Efeito |
|--------|--------|--------|
| Pedido de compra aprovado | — | **Não** gera obrigação |
| Recebimento confirmado | `purchasing.purchase_order_received` | Gera AP proporcional ao valor recebido |
| Pedido de venda confirmado | — | **Não** gera receita financeira |
| Expedição confirmada | `fulfillment.shipment_confirmed` | Gera AR operacional (substituível por faturamento futuro) |

Parcelas usam o **snapshot** de condição de pagamento da origem. A última parcela absorve resíduos de centavos.

## Ledger e saldo

`FinanceLedgerService.post` faz `SELECT … FOR UPDATE` na conta, valida saldo insuficiente e grava movimento com `idempotencyKey` opcional. Estornos criam liquidação `REVERSAL` e movimentos inversos — nunca apagam histórico.

## Integração

O worker roteia eventos de recebimento/expedição para a fila `finance`, executando reconhecimento idempotente via `ProcessedEvent` + `recognitionKey`. Falhas seguem retry BullMQ e dead-letter do outbox (8 tentativas).

## Segurança

Isolamento por `organizationId` em todas as consultas. Permissões granulares (`payables.*`, `receivables.*`, `finance_*`). O backend rejeita alocação acima do aberto e estorno duplicado.
