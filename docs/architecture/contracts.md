# Gestão de Contratos (Execução 08)

## Escopo

Módulo de Contract Management:

- Cadastro tipado (cliente, fornecedor, serviço, fornecimento, interno, outro)
- Partes externas via `BusinessPartner`
- Ciclo de vida `DRAFT → IN_REVIEW → APPROVED → ACTIVE → …`
- Vigência, aviso prévio e renovação auditável
- Obrigações com status e vínculo opcional a entregáveis de projeto
- Documentos versionados referenciando `StoredFile` (MinIO)
- Aditivos com aprovação e aplicação de valor/vigência
- Cronograma de pagamentos **previsto** (não gera AP/AR automaticamente)
- Alertas de vencimento e obrigações atrasadas
- Associação opcional a projetos

## Regra financeira

Parcelas em `ContractPaymentSchedule` são **previsão**. A criação/aprovação/ativação do contrato **não** gera `Payable`/`Receivable`. Títulos financeiros devem nascer de eventos de execução/faturamento explícitos (reconhecimento futuro).

## Renovação

`POST /contracts/:id/renew` registra `ContractRenewal`, atualiza `endDate` e mantém/reativa o contrato como `ACTIVE` após histórico `RENEWED`, com outbox `contracts.contract_renewed`.

## Integração com Projetos

`ProjectContractLink` é a ponte. `ContractsModule` e `ProjectsModule` **não** se importam mutuamente; ambos usam Prisma. Obrigações podem referenciar `projectDeliverableId`.

Ver ADR 026.
