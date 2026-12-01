import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { fmtDate, fmtMoney, fmtNumber, InlineEmpty, Section } from '../../components/module-ui';
import { dateOrderError, HrStatus, HrTable } from './hr-ui';
import {
  CANDIDATE_STATUS_LABELS,
  EMPLOYMENT_STATUS_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  enumLabel,
  LEAVE_TYPE_LABELS,
  REQUISITION_STATUS_LABELS,
  type HrReportSummary,
} from './hr-types';

function CountTable({ heads, labels, data, status }: { heads: [string, string]; labels: Record<string, string>; data: Record<string, number>; status?: boolean }) {
  const entries = Object.entries(data);
  if (!entries.length) return <InlineEmpty>Sem dados no período.</InlineEmpty>;
  return (
    <HrTable heads={heads}>
      {entries.map(([k, v]) => (
        <tr key={k}>
          <td>{status ? <HrStatus status={k} /> : enumLabel(labels, k)}</td>
          <td className="tabular-nums">{fmtNumber(v, 0)}</td>
        </tr>
      ))}
    </HrTable>
  );
}

export function HrReportsPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState<{ from: string; to: string }>({ from: '', to: '' });
  const [filterError, setFilterError] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['hr-report', applied],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (applied.from) qs.set('from', applied.from);
      if (applied.to) qs.set('to', applied.to);
      const s = qs.toString();
      return api<HrReportSummary>(`/hr/reports/summary${s ? `?${s}` : ''}`);
    },
  });
  const d = q.data;

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Relatórios de RH"
        description="Headcount, turnover, afastamentos, recrutamento e alocações no período selecionado (padrão: últimos 90 dias)."
      />

      <form
        className="mb-6 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          const msg = dateOrderError(from, to, 'A data final deve ser igual ou posterior à data inicial.');
          setFilterError(msg);
          if (!msg) setApplied({ from, to });
        }}
      >
        <div>
          <label className="label" htmlFor="rp-from">
            De
          </label>
          <input id="rp-from" className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="rp-to">
            Até
          </label>
          <input id="rp-to" className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <button className="btn-primary" type="submit">
            Aplicar
          </button>
          <button
            className="btn-secondary"
            type="button"
            onClick={() => {
              setFrom('');
              setTo('');
              setFilterError(null);
              setApplied({ from: '', to: '' });
            }}
          >
            Limpar
          </button>
        </div>
      </form>
      <ErrorBanner message={filterError} />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {q.isError ? <EmptyState title="Relatório indisponível" /> : null}

      {d ? (
        <>
          <p className="mb-4 text-xs text-ink-faint">
            Período: {fmtDate(d.period.from)} a {fmtDate(d.period.to)}
          </p>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Headcount atual" value={d.headcount.current} />
            <KpiCard label="Admissões no período" value={d.turnover.hires} />
            <KpiCard label="Desligamentos no período" value={d.turnover.terminations} emphasis={d.turnover.terminations > 0} />
            <KpiCard label="Turnover" value={`${fmtNumber(d.turnover.turnoverRatePct, 2)}%`} sub={`Headcount: ${d.turnover.headcountStart} → ${d.turnover.headcountEnd}`} />
            <KpiCard label="Colaboradores alocados" value={d.allocations.employeesAllocated} />
            <KpiCard label="Carga média" value={`${fmtNumber(d.allocations.averageLoadPct, 2)}%`} />
            <KpiCard label="Superalocados" value={d.allocations.overallocatedEmployees} emphasis={d.allocations.overallocatedEmployees > 0} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Headcount por departamento">
              {d.headcount.byDepartment.length ? (
                <HrTable heads={['Departamento', 'Colaboradores']}>
                  {d.headcount.byDepartment.map((r, i) => (
                    <tr key={r.department?.id ?? `none-${i}`}>
                      <td>{r.department ? (r.department.name ?? r.department.code ?? r.department.id) : 'Sem departamento'}</td>
                      <td className="tabular-nums">{r.count}</td>
                    </tr>
                  ))}
                </HrTable>
              ) : (
                <InlineEmpty>Sem dados.</InlineEmpty>
              )}
            </Section>
            <Section title="Headcount por vínculo">
              <CountTable heads={['Vínculo', 'Colaboradores']} labels={EMPLOYMENT_TYPE_LABELS} data={d.headcount.byEmploymentType} />
            </Section>
            <Section title="Colaboradores por situação">
              <CountTable heads={['Situação', 'Colaboradores']} labels={EMPLOYMENT_STATUS_LABELS} data={d.headcount.byStatus} status />
            </Section>
            <Section title="Dias de afastamento aprovados (por tipo)">
              <CountTable heads={['Tipo', 'Dias']} labels={LEAVE_TYPE_LABELS} data={d.leave.approvedDaysByType} />
            </Section>
            <Section title="Requisições por situação">
              <CountTable heads={['Situação', 'Requisições']} labels={REQUISITION_STATUS_LABELS} data={d.recruitment.requisitionsByStatus} status />
            </Section>
            <Section title="Candidatos por etapa">
              <CountTable heads={['Etapa', 'Candidatos']} labels={CANDIDATE_STATUS_LABELS} data={d.recruitment.candidatesByStatus} status />
            </Section>
          </div>

          {d.payroll ? (
            <Section title="Folha base por moeda">
              {d.payroll.length ? (
                <HrTable heads={['Moeda', 'Total de salários base']}>
                  {d.payroll.map((p) => (
                    <tr key={p.currency}>
                      <td>{p.currency}</td>
                      <td className="tabular-nums">{fmtMoney(p.totalBaseSalary, p.currency)}</td>
                    </tr>
                  ))}
                </HrTable>
              ) : (
                <InlineEmpty>Sem dados.</InlineEmpty>
              )}
            </Section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
