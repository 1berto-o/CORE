# Domínio de produção, engenharia e MRP

## Escopo (Execução 05)

Engenharia de produto (BOM multinível, roteiros, centros de trabalho), ordens de produção com apontamentos e consumo integrado ao ledger de estoque, custeio operacional e MRP com sugestões aprováveis.

## Entidades principais

- **BomHeader / BomItem** — estrutura versionada; aprovação; snapshot nas OPs
- **RoutingHeader / RoutingOperation** — operações, tempos, centro de trabalho
- **WorkCenter / ProductionResource / Downtime** — capacidade e indisponibilidade
- **ProductionOrder** — ciclo DRAFT→…→COMPLETED/CANCELLED com snapshots
- **ProductionReport** — apontamentos imutáveis (reversão auditável futura via flag)
- **ProductionMaterialIssue** — reserva/consumo/devolução/refugo rastreável
- **MrpRun / MrpRequirement / MrpSuggestion** — execução, explosão e sugestões

## Regras de estoque

Toda movimentação passa por `StockLedgerService.applyMovement` (`ISSUE`, `PRODUCTION`, `SCRAP`, `RESERVE`, `RELEASE`). Saldo negativo é rejeitado. Produto acabado entra no estoque com custo médio móvel a partir do custo realizado da OP.

## MRP

1. Demanda: pedidos `CONFIRMED` / `IN_FULFILLMENT` (+ forecast opcional)
2. Explosão multinível da BOM aprovada (agrega componentes, anti-ciclo)
3. Liquidez: `onHand − reserved − blocked + onOrder + inProduction − safety`
4. Lotes: mínimo e múltiplo
5. Sugestões `PRODUCE` / `PURCHASE` — sem execução automática
6. Conversão gera OP rascunho ou solicitação de compra

## Custeio operacional

Custo planejado = materiais da BOM × custos médios. Custo realizado = issues − returns + (tempos × taxas de centro, quando apontados). Custo unitário = realizado / qty boa. Não gera títulos financeiros.

## Segurança

Permissões `bom.*`, `routing.*`, `work_centers.*`, `production_orders.*`, `production.consume`, `production.costs.read`, `mrp.*`. Isolamento por `organizationId`.
