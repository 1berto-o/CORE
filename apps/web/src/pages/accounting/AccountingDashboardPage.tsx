import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { fmtDate, fmtMoney, Section } from '../../components/module-ui';
import {
  AccountingPeriodItem,
  useAccountingCompany,
} from './accounting-types';
import { CompanySelector } from './AccountingCompanySelector';

interface AccountingDashboardResponse {
  companyId: string;
  period: { id: string; code: string; name: string; status: string } | null;
  startDate: string;
  endDate: string;
  kpis: {
    totalAssets: string;
    totalLiabilities: string;
    totalEquity: string;
    netRevenue: string;
    netResult: string;
    isBalanced: boolean;
    draftEntries: number;
    postedEntries: number;
    pendingIntegrations: number;
    failedIntegrations: number;
    openPeriodsCount: number;
    closedPeriodsCount: number;
  };
}

export function AccountingDashboardPage() {
  const { hasPermission } = useAuth();
  const { companies, companyId, setCompanyId } = useAccountingCompany();
  const [periodId, setPeriodId] = useState('');
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);

  const periodsQ = useQuery({
    queryKey: ['accounting-periods-select', companyId],
    queryFn: () =>
      api<AccountingPeriodItem[]>(
        `/accounting/periods${companyId ? `?companyId=${companyId}` : ''}`,
      ),
    enabled: Boolean(companyId) && hasPermission('accounting.periods.read'),
  });

  const qs = new URLSearchParams();
  if (companyId) qs.set('companyId', companyId);
  if (periodId) qs.set('periodId', periodId);

  const dashQ = useQuery({
    queryKey: ['accounting-dashboard', companyId, periodId],
    queryFn: () => api<AccountingDashboardResponse>(`/accounting/dashboard?${qs.toString()}`),
    enabled: Boolean(companyId),
  });

  const verifyMut = useMutation({
    mutationFn: () => {
      const vqs = new URLSearchParams();
      if (companyId) vqs.set('companyId', companyId);
      if (periodId) vqs.set('periodId', periodId);
      return api<{ isConsistent: boolean; checkedKeys: number; mismatches: unknown[] }>(
        `/accounting/balances/verify?${vqs.toString()}`,
      );
    },
    onSuccess: (res) => {
      setVerifyMsg(
        res.isConsistent
          ? `Conferência íntegra: ${res.checkedKeys} saldo(s) verificados contra as linhas contabilizadas sem divergência.`
          : `Atenção: ${res.mismatches.length} divergência(s) detectada(s) nos saldos materializados.`,
      );
    },
  });

  const d = dashQ.data;

  return (
    <div>
      <PageHeader
        eyebrow="Contabilidade & Razão Geral"
        title="Visão Contábil Consolidada"
        description="Acompanhamento de partidas dobradas, resultado por competência, períodos fiscais e integrações operacionais."
        actions={
          <>
            <CompanySelector
              companies={companies}
              companyId={companyId}
              onChange={(id) => {
                setCompanyId(id);
                setPeriodId('');
              }}
            />
            {hasPermission('accounting.entries.create') ? (
              <Link className="btn-primary" to="/accounting/entries/new">
                Novo Lançamento
              </Link>
            ) : null}
            {hasPermission('accounting.reports.read') ? (
              <Link className="btn-secondary" to="/accounting/reports">
                Balancete & DRE
              </Link>
            ) : null}
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="w-[16rem]">
          <Select
            size="sm"
            ariaLabel="Período contábil"
            value={periodId}
            loading={periodsQ.isLoading}
            onChange={setPeriodId}
            options={[
              { value: '', label: 'Período atual automático' },
              ...(periodsQ.data || []).map((p) => ({
                value: p.id,
                label: `${p.code} — ${p.name} (${p.status === 'OPEN' ? 'Aberto' : 'Fechado'})`,
              })),
            ]}
          />
        </div>

        {hasPermission('accounting.reports.read') ? (
          <button
            type="button"
            className="btn-secondary py-1.5 text-xs"
            onClick={() => verifyMut.mutate()}
            disabled={verifyMut.isPending}
          >
            {verifyMut.isPending ? 'Verificando...' : 'Verificar Integridade dos Saldos'}
          </button>
        ) : null}
      </div>

      <ErrorBanner message={dashQ.isError ? queryErrorMessage(dashQ.error) : null} />
      <ErrorBanner message={verifyMut.isError ? queryErrorMessage(verifyMut.error) : null} />
      {verifyMsg ? (
        <div className="mb-4 rounded-lg border border-accent/30 bg-accent/10 px-4 py-2.5 text-sm text-ink">
          {verifyMsg}
        </div>
      ) : null}

      {dashQ.isLoading ? <LoadingBlock /> : null}
      {dashQ.isError ? <EmptyState title="Dashboard contábil indisponível" /> : null}

      {d ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Ativo Total" value={fmtMoney(d.kpis.totalAssets)} emphasis />
            <KpiCard label="Passivo Exigível" value={fmtMoney(d.kpis.totalLiabilities)} />
            <KpiCard label="Patrimônio Líquido (+ Res.)" value={fmtMoney(d.kpis.totalEquity)} />
            <KpiCard
              label="Equilíbrio Contábil"
              value={d.kpis.isBalanced ? 'Equilibrado (D = C)' : 'Desequilíbrio'}
              emphasis={d.kpis.isBalanced}
              sub={`${fmtDate(d.startDate)} a ${fmtDate(d.endDate)}`}
            />
            <KpiCard label="Receita Líquida (Período)" value={fmtMoney(d.kpis.netRevenue)} />
            <KpiCard
              label="Resultado do Período (DRE)"
              value={fmtMoney(d.kpis.netResult)}
              emphasis={Number(d.kpis.netResult) > 0}
            />
            <KpiCard
              label="Lançamentos no Período"
              value={`${d.kpis.postedEntries} contabilizados`}
              sub={`${d.kpis.draftEntries} em rascunho`}
            />
            <KpiCard
              label="Integrações Automáticas"
              value={`${d.kpis.failedIntegrations} falha(s)`}
              sub={`${d.kpis.pendingIntegrations} pendente(s) · ${d.kpis.openPeriodsCount} períodos abertos`}
              emphasis={d.kpis.failedIntegrations > 0}
            />
          </div>

          <Section title="Acessos Rápidos">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Link to="/accounting/charts" className="card-panel block p-4 transition hover:border-accent/50">
                <div className="text-sm font-semibold text-ink">Plano de Contas</div>
                <p className="mt-1 text-xs text-ink-muted">
                  Estrutura sintética/analítica, naturezas e detalhamento contábil.
                </p>
              </Link>
              <Link to="/accounting/entries" className="card-panel block p-4 transition hover:border-accent/50">
                <div className="text-sm font-semibold text-ink">Lançamentos & Estornos</div>
                <p className="mt-1 text-xs text-ink-muted">
                  Rascunhos, contabilização atômica, partidas dobradas e estornos.
                </p>
              </Link>
              <Link to="/accounting/periods" className="card-panel block p-4 transition hover:border-accent/50">
                <div className="text-sm font-semibold text-ink">Exercícios & Fechamento</div>
                <p className="mt-1 text-xs text-ink-muted">
                  Abertura, fechamento mensal, reabertura auditada e apuração anual.
                </p>
              </Link>
              <Link to="/accounting/integrations" className="card-panel block p-4 transition hover:border-accent/50">
                <div className="text-sm font-semibold text-ink">Regras & Integrações</div>
                <p className="mt-1 text-xs text-ink-muted">
                  Regras de contabilização automática, pendências e reprocessamento.
                </p>
              </Link>
            </div>
          </Section>
        </>
      ) : null}
    </div>
  );
}
