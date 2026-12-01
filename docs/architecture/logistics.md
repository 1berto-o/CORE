# Logística e Transporte (Execução 06)

## Escopo

Domínio avançado de logística integrado a fulfillment, estoque e financeiro:

- Transportadoras (próprias/terceiras) reutilizando `BusinessPartner`
- Frota, motoristas e indisponibilidades
- Tabelas de frete e cotações determinísticas (Decimal)
- Cargas (consolidação de shipments), viagens e rotas
- Eventos append-only, ocorrências, POD
- Logística reversa com destinação via `StockLedger`
- Reconhecimento de frete a pagar (`LOGISTICS_FREIGHT_COST_READY`)

## Interface web (operacional)

Rotas sob o menu **Logística**. Ações respeitam RBAC (`hasPermission`); o backend permanece autoridade.

| Área | Rotas UI | Operações |
|------|----------|-----------|
| Dashboard | `/logistics` | KPIs reais do contexto |
| Transportadoras | `/carriers`, `/carriers/:id` | Criar, editar, ativar/desativar, serviços e regiões |
| Frota | `/fleet` | Veículos/motoristas, edição, indisponibilidades |
| Frete | `/freight-tables`, `/freight-quotes` | Tabelas + linhas, ativar, cotar e selecionar opção |
| Cargas | `/loads`, `/loads/:id` | Criar, planejar, liberar, trânsito, concluir, cancelar |
| Rotas / Viagens | `/logistics-routes`, `/trips` | Criar rotas/viagens; iniciar/concluir viagem |
| Rastreamento | `/tracking` | Listar e registrar eventos (imutáveis) |
| Ocorrências | `/occurrences` | Abrir, filtrar, resolver |
| POD | `/proofs-of-delivery` | Listar e registrar comprovante com itens do shipment |
| Reversa | `/reverse-logistics`, `/:id` | Solicitar → submeter → aprovar → receber → inspecionar/encerrar |

Não há formulários que inventem operações inexistentes na API. Cálculo de frete e validações de estado ficam no backend.

## Entidades principais

`Carrier`, `CarrierService`, `CarrierRegion`, `Vehicle`, `Driver`, `FreightTable`, `FreightQuote`, `LogisticsLoad`, `LoadShipment`, `LogisticsRoute`, `LogisticsTrip`, `LogisticsEvent`, `LogisticsOccurrence`, `ProofOfDelivery`, `ReverseLogisticsRequest`.

## Máquinas de estado

- Carga: `LOAD_TRANSITIONS` em `@core/contracts`
- Viagem: `TRIP_TRANSITIONS`
- Reversa: `REVERSE_LOGISTICS_TRANSITIONS`

## Frete

Cálculo puro em `freight-calc.ts`: faixa peso/volume × origem/destino → fixo + R$/kg + R$/m³ + ad valorem, com mínimo. Cotação compara tabelas `ACTIVE` vigentes. A UI apenas exibe opções retornadas pela API.

## Integrações

| Domínio | Uso |
|---------|-----|
| Fulfillment | Shipments alocados 1:1 em cargas (`LoadShipment.shipmentId` unique); UI de carga/POD consulta `/shipments` |
| Estoque | Reversa → RETURN / BLOCK / SCRAP via ledger (REINTEGRATE/QUARANTINE/SCRAP) |
| Financeiro | AP frete único por carga (`AP:LOAD:{id}:inst:1`) via ProcessedEvent + Outbox |
| Purchasing | Sem vínculo operacional de transporte de entrada nesta execução (ver limitações) |
| Admin | Multi-tenant + RBAC granular `carriers.*`, `loads.*`, etc. |

## Eventos Outbox

`logistics.load_released|load_completed|trip_started|trip_completed|delivery_confirmed|occurrence_recorded|reverse_approved|reverse_received|freight_cost_ready`

Idempotência: `idempotencyKey` em cargas/reversas; reconhecimento financeiro via `ProcessedEvent` para `LOGISTICS_FREIGHT_COST_READY` (reprocessamento não duplica AP).

## Permissões (principais)

`logistics.dashboard.read`, `carriers.read|manage`, `fleet.read|manage`, `drivers.read|manage`, `freight_tables.*`, `freight_quotes.*`, `loads.create|plan|release|execute|complete|cancel|read`, `trips.read|manage`, `routes.read|manage`, `logistics.events.read|record`, `occurrences.read|manage`, `deliveries.read|confirm`, `reverse_logistics.read|manage|approve`.

## Como usar (fluxo típico de saída)

1. Cadastre transportadora, serviços/regiões, veículo e motorista.
2. Crie/ative tabela de frete; solicite cotação e selecione opção.
3. Crie carga com shipment elegível; planeje e liberar.
4. Crie viagem vinculada; inicie e conclua.
5. Registre eventos e ocorrências conforme necessidade.
6. Registre POD; conclua a carga quando elegível.
7. Para devolução: solicite reversa → submeter → aprovar → receber → inspecionar com destinação.

## Limitações conhecidas

- **Transporte de entrada (compras):** não há endpoints/contratos ligando `GoodsReceipt` / pedidos de compra a cargas, viagens ou rastreio. Purchasing trata recebimento de mercadoria sem entidade de transporte inbound. Para habilitar no futuro seriam necessários, no mínimo: modelo/API de inbound shipment ou vínculo `purchaseOrderId`/`goodsReceiptId` em carga/viagem, transições e UI dedicada. **Fora desta execução** para não inventar fluxo sem suporte real.
- Reversa: não há endpoint de *rejeição* explícito após submit (apenas aprovar e seguir o ciclo).
- Viagens: não há `GET /trips/:id` nem cancelamento de viagem na API; ações ficam na listagem.
- Cargas: adicionar/remover shipments após criação depende do estado e da API atual (criação com shipments no POST).
- Anexos de POD usam `evidenceFileId` via Files/MinIO existentes; a UI atual registra POD sem upload dedicado nesta consolidação.
- Eventos de rastreio são append-only (sem edição/exclusão).
