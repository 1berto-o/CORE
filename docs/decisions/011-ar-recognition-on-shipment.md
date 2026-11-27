# ADR 011 — Reconhecimento de contas a receber na expedição

## Status

Aceito (Execução 04)

## Contexto

Pedidos de venda confirmados reservam estoque; a expedição confirma a saída física. Ainda não há faturamento/NF-e. É preciso gerar AR operacional sem confundir com receita contábil ou fiscal.

## Decisão

Gerar títulos a receber no evento `fulfillment.shipment_confirmed`, proporcional às quantidades expedidas e ao preço líquido do snapshot do pedido. A política fica em `settings.finance.recognition.arOn` e pode ser substituída por evento de faturamento sem alterar o modelo de títulos.

## Consequências

- AR reflete entrega operacional, não NF.
- Reprocessamento é seguro via `ProcessedEvent` + `recognitionKey`.
- Serviços no pedido sem expedição física não geram AR nesta fase.
