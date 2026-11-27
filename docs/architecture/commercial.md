# Domínio comercial

## Agregados

- BusinessPartner (+ addresses/contacts)
- CatalogItem (PRODUCT|SERVICE), ProductCategory, UnitOfMeasure
- PriceList / PriceListItem
- PaymentTerm / schedule
- Quotation (+ items, status history)
- SalesOrder (+ items, status history)
- DocumentSequence (numeração concorrente)

## Máquinas de estado

Ver `@core/contracts` (`QUOTATION_TRANSITIONS`, `SALES_ORDER_TRANSITIONS`).

## Eventos (outbox)

`quotation.approved|converted|...`, `sales_order.created|approved|confirmed|cancelled`.

## Não incluso (próximas etapas)

Estoque físico, contas a receber, faturamento fiscal.
