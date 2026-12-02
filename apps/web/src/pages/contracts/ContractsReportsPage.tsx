import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { InlineEmpty, Section, StatusPill, fmtMoney, statusLabel } from '../../components/module-ui';
import { CONTRACT_TYPE_LABELS, typeOptions, type ContractType, type ContractsReportSummary } from './contract-types';

function Table({ heads, children }: { heads: string[]; children: React.ReactNode }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function ContractsReportsPage() {
  const [contractType, setContractType] = useState('');
  const q = useQuery({
    queryKey: ['contracts-report-summary', contractType],
    queryFn: () =>
      api<ContractsReportSummary>(`/contracts/reports/summary${contractType ? `?contractType=${contractType}` : ''}`),
  });
  const r = q.data;

  return (
    <div>
      <PageHeader
        eyebrow="Contratos"
        title="Relatórios de contratos"
        description="Resumo por status, tipo, vencimentos, obrigações, aditivos e previsão de pagamentos."
      />
      <div className="mb-4 max-w-xs">
        <label className="label" htmlFor="cr-type">
          Tipo de contrato
        </label>
        <Select
          id="cr-type"
          ariaLabel="Tipo de contrato"
          value={contractType}
          onChange={setContractType}
          options={[
            { value: '', label: 'Todos' },
            ...typeOptions().map((o) => ({ value: o.value, label: o.label })),
          ]}
        />
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {q.isError ? <EmptyState title="Relatório indisponível" /> : null}
      {r ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Vencem em 30 dias" value={r.expiring.in30Days} emphasis={r.expiring.in30Days > 0} />
            <KpiCard label="Vencem em 60 dias" value={r.expiring.in60Days} />
            <KpiCard label="Vencem em 90 dias" value={r.expiring.in90Days} />
            <KpiCard label="Renovações registradas" value={r.renewals} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Contratos por status">
              {r.byStatus.length ? (
                <Table heads={['Status', 'Qtd']}>
                  {r.byStatus.map((x) => (
                    <tr key={x.status}>
                      <td>
                        <StatusPill status={x.status} />
                      </td>
                      <td className="tabular-nums">{x.count}</td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <InlineEmpty>Sem contratos.</InlineEmpty>
              )}
            </Section>

            <Section title="Contratos por tipo">
              {r.byType.length ? (
                <Table heads={['Tipo', 'Qtd']}>
                  {r.byType.map((x) => (
                    <tr key={x.contractType}>
                      <td>{CONTRACT_TYPE_LABELS[x.contractType as ContractType] || x.contractType}</td>
                      <td className="tabular-nums">{x.count}</td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <InlineEmpty>Sem contratos.</InlineEmpty>
              )}
            </Section>

            <Section title="Valor por status">
              {r.valueByStatus.length ? (
                <Table heads={['Status', 'Moeda', 'Total']}>
                  {r.valueByStatus.map((x) => (
                    <tr key={`${x.status}-${x.currency}`}>
                      <td>
                        <StatusPill status={x.status} />
                      </td>
                      <td>{x.currency}</td>
                      <td>{fmtMoney(x.total, x.currency)}</td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <InlineEmpty>Sem valores registrados.</InlineEmpty>
              )}
            </Section>

            <Section title="Obrigações por status">
              {r.obligationsByStatus.length ? (
                <Table heads={['Status', 'Qtd']}>
                  {r.obligationsByStatus.map((x) => (
                    <tr key={x.status}>
                      <td>
                        <StatusPill status={x.status} />
                      </td>
                      <td className="tabular-nums">{x.count}</td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <InlineEmpty>Sem obrigações.</InlineEmpty>
              )}
            </Section>

            <Section title="Aditivos por status">
              {r.amendmentsByStatus.length ? (
                <Table heads={['Status', 'Qtd', 'Δ Valor']}>
                  {r.amendmentsByStatus.map((x) => (
                    <tr key={x.status}>
                      <td>
                        <StatusPill status={x.status} />
                      </td>
                      <td className="tabular-nums">{x.count}</td>
                      <td>{fmtMoney(x.valueDelta)}</td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <InlineEmpty>Sem aditivos.</InlineEmpty>
              )}
            </Section>

            <Section title="Previsão de pagamentos (planejamento)">
              {r.paymentForecast.length ? (
                <Table heads={['Direção', 'Status', 'Qtd', 'Total']}>
                  {r.paymentForecast.map((x) => (
                    <tr key={`${x.direction}-${x.status}`}>
                      <td>{statusLabel(x.direction)}</td>
                      <td>
                        <StatusPill status={x.status} />
                      </td>
                      <td className="tabular-nums">{x.count}</td>
                      <td>{fmtMoney(x.total)}</td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <InlineEmpty>Sem parcelas previstas.</InlineEmpty>
              )}
            </Section>
          </div>
        </>
      ) : null}
    </div>
  );
}
