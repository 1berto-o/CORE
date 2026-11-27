# Domínio de estoque, compras e fulfillment

## Fronteiras

- **Warehousing**: armazéns e locais hierárquicos.
- **Inventory**: saldos materializados + livro imutável (`StockMovement`) + reservas + transferências + inventários.
- **Purchasing**: solicitações, pedidos de compra e recebimentos.
- **Fulfillment**: separação e expedição de pedidos de venda.

## Disponibilidade

`disponível = onHand - reserved - blocked`

Saldo negativo é proibido. Atualização de saldo e lançamento no livro ocorrem na mesma transação com `SELECT … FOR UPDATE`.

## Reservas

Na confirmação do pedido de venda (`CONFIRMED`), produtos físicos são reservados no armazém padrão da empresa/filial. Serviços não geram reserva. Cancelamento libera reservas ativas. Expedição confirma saída física e consome reserva.

## Valoração

Custo médio móvel ponderado nas entradas de recebimento confirmado (`avg_unit_cost`). Transferências movem quantidade sem duplicar valor total.

## Eventos (outbox)

`inventory.stock_received|reserved|released|dispatched|adjusted`, `inventory.transfer_*`, `purchasing.purchase_order_*`, `fulfillment.picking_completed`, `fulfillment.shipment_confirmed`.
