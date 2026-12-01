import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { Section, StatusPill, fmtDate, fmtMoney } from '../../components/module-ui';
import { CONTRACT_STATUSES, type ContractsDashboard, type ExpiringRow } from './contract-types';

function ExpiringTable({ rows, danger }: { rows: ExpiringRow[]; danger?: boolean }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Número</th>
            <th>Título</th>
            <th>Término</th>
            <th>Aviso (dias)</th>
            <th>Renovação automática</th>
            {!danger ? <th>Dias restantes</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="font-mono text-xs">
                <Link className="text-accent hover:underline" to={`/contracts/${r.id}`}>
                  {r.number}
                </Link>
              </td>
              <td>{r.title}</td>
              <td className={danger ? 'font-medium text-danger' : ''}>{fmtDate(r.endDate)}</td>
              <td>{r.noticeDays}</td>
              <td>{r.autoRenew ? 'Sim' : 'Não'}</td>
              {!danger ? <td>{r.daysToEnd ?? '—'}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ContractsDashboardPage() {
  const { hasPermission } = useAuth();
  const q = useQuery({
    queryKey: ['contracts-dashboard'],
    queryFn: () => api<ContractsDashboard>('/contracts/dashboard'),
  });
  const d = q.data;

  return (
    <div>
      <PageHeader
        eyebrow="Contratos"
        title="Dashboard de contratos"
        description="Contratos ativos, vencimentos, obrigações e aditivos do contexto ativo."
        actions={
          <>
            {hasPermission('contracts.contracts.read') ? (
              <Link className="btn-secondary" to="/contracts/list">
                Contratos
              </Link>
            ) : null}
            {hasPermission('contracts.obligations.read') ? (
              <Link className="btn-secondary" to="/contracts/obligations">
                Obrigações
              </Link>
            ) : null}
          </>
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {q.isError ? <EmptyState title="Dashboard indisponível" /> : null}
      {d ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Contratos ativos" value={d.active} />
            <KpiCard label="Vencendo no prazo de aviso" value={d.expiring.count} emphasis={d.expiring.count > 0} />
            <KpiCard label="Ativos além do término" value={d.activePastEndDate.count} emphasis={d.activePastEndDate.count > 0} />
            <KpiCard label="Expirados" value={d.expired} />
            <KpiCard label="Obrigações atrasadas" value={d.overdueObligations} emphasis={d.overdueObligations > 0} />
            <KpiCard label="Aditivos em revisão" value={d.amendmentsInReview} />
            <KpiCard label="Suspensos" value={d.suspended} />
            <KpiCard
              label="Valor contratado (ativos)"
              value={
                d.totalContractedValueByCurrency.length > 1
                  ? '—'
                  : fmtMoney(d.totalContractedValue, d.totalContractedValueByCurrency[0]?.currency || 'BRL')
              }
              sub={
                d.totalContractedValueByCurrency.length > 1
                  ? d.totalContractedValueByCurrency.map((c) => fmtMoney(c.total, c.currency)).join(' · ')
                  : undefined
              }
            />
          </div>

          <Section title="Contratos por status">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
              {CONTRACT_STATUSES.map((s) => (
                <div key={s} className="card-panel p-3 text-sm">
                  <StatusPill status={s} />
                  <div className="mt-2 font-display text-2xl font-semibold tabular-nums text-ink">
                    {d.contractsByStatus[s] ?? 0}
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Vencendo em breve">
            {d.expiring.items.length ? (
              <ExpiringTable rows={d.expiring.items} />
            ) : (
              <EmptyState title="Nenhum contrato vencendo" hint="Nenhum contrato ativo está dentro do seu prazo de aviso." />
            )}
          </Section>

          {d.activePastEndDate.items.length ? (
            <Section title="Ativos com data de término vencida">
              <ExpiringTable rows={d.activePastEndDate.items} danger />
            </Section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
