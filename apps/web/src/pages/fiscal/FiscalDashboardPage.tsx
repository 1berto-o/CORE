import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BookOpen, Calculator, FileSpreadsheet, ReceiptText, Scale, Workflow } from 'lucide-react';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, KpiCard, LoadingBlock, PageHeader } from '../../components/ui';
import { fmtDate, fmtMoney, Section } from '../../components/module-ui';
import { FiscalCompanySelect } from './FiscalCompanySelect';
import {
  fiscalStatusBadgeClass,
  REGIME_LABELS,
  REFORM_MODE_LABELS,
  TAX_TYPE_LABELS,
  useFiscalCompany,
} from './fiscal-types';

interface DashboardData {
  companyId: string;
  profile: {
    id: string;
    taxRegime: string;
    crt: number;
    uf: string;
    municipalityName?: string | null;
    stateRegistration?: string | null;
    environment: string;
    taxReformMode: string;
    company: { legalName: string; tradeName?: string | null; document: string };
  } | null;
  activeRulesCount: number;
  openPeriods: Array<{ id: string; code: string; year: number; month: number; status: string }>;
  docsByStatus: Record<string, number>;
  latestApuration: {
    id: string;
    version: number;
    status: string;
    executedAt: string;
    totalDebits: string;
    totalCredits: string;
    totalNetPayable: string;
    documentCount: number;
    period: { id: string; code: string; status: string };
    lines: Array<{
      id: string;
      taxType: string;
      taxableBase: string;
      debitAmount: string;
      creditAmount: string;
      netPayableAmount: string;
      carriedCreditAmount: string;
    }>;
  } | null;
  openDivergencesCount: number;
  pendingIntegrationsCount: number;
  upcomingObligations: Array<{
    id: string;
    number: string;
    taxType: string;
    dueDate: string;
    amount: string;
    status: string;
    payableId?: string | null;
  }>;
}

export function FiscalDashboardPage() {
  const { companies, companyId, setCompanyId } = useFiscalCompany();

  const dashQ = useQuery({
    queryKey: ['fiscal-dashboard', companyId],
    queryFn: () => api<DashboardData>(`/fiscal/dashboard?companyId=${companyId}`),
    enabled: Boolean(companyId),
  });

  const d = dashQ.data;
  const totalDocs = d
    ? Object.values(d.docsByStatus).reduce((acc, v) => acc + v, 0)
    : 0;

  return (
    <div>
      <PageHeader
        eyebrow="Gestão Fiscal & Tributária Brasileira"
        title="Visão Fiscal Consolidada"
        description="Acompanhamento de regras versionadas, preparação de documentos fiscais, apuração por tributo, transição IBS/CBS e obrigações a recolher."
        actions={
          <FiscalCompanySelect
            companies={companies}
            companyId={companyId}
            onChange={setCompanyId}
          />
        }
      />

      {dashQ.error ? <ErrorBanner message={queryErrorMessage(dashQ.error)} /> : null}
      {dashQ.isLoading ? <LoadingBlock label="Carregando painel fiscal..." /> : null}

      {d ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Regime Tributário"
              value={d.profile ? REGIME_LABELS[d.profile.taxRegime] || d.profile.taxRegime : 'Não configurado'}
              sub={
                d.profile
                  ? `UF ${d.profile.uf} • CRT ${d.profile.crt} • ${REFORM_MODE_LABELS[d.profile.taxReformMode] || d.profile.taxReformMode}`
                  : 'Configure o perfil fiscal da empresa'
              }
              emphasis
            />
            <KpiCard
              label="Regras Tributárias Ativas"
              value={d.activeRulesCount}
              sub={`${d.openPeriods.length} período(s) fiscal(is) aberto(s)`}
            />
            <KpiCard
              label="Documentos Fiscais"
              value={totalDocs}
              sub={`${d.docsByStatus.DRAFT || 0} rascunho • ${d.docsByStatus.PREPARED_UNTRANSMITTED || 0} preparados`}
            />
            <KpiCard
              label="Divergências & Fila"
              value={d.openDivergencesCount + d.pendingIntegrationsCount}
              sub={`${d.openDivergencesCount} divergência(s) • ${d.pendingIntegrationsCount} pendência(s) Outbox`}
            />
          </div>

          {/* Quick Navigation Grid */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Link to="/fiscal/registers" className="card-panel flex items-center gap-3 p-4 transition hover:border-accent">
              <BookOpen className="text-accent-strong" size={20} />
              <div>
                <div className="text-sm font-semibold text-ink">Cadastros & Tabelas</div>
                <div className="text-xs text-ink-muted">NCM, CEST, CFOP e Perfis</div>
              </div>
            </Link>
            <Link to="/fiscal/rules" className="card-panel flex items-center gap-3 p-4 transition hover:border-accent">
              <Calculator className="text-accent-strong" size={20} />
              <div>
                <div className="text-sm font-semibold text-ink">Regras & Simulador</div>
                <div className="text-xs text-ink-muted">Versões, vigências e cálculo</div>
              </div>
            </Link>
            <Link to="/fiscal/documents" className="card-panel flex items-center gap-3 p-4 transition hover:border-accent">
              <ReceiptText className="text-accent-strong" size={20} />
              <div>
                <div className="text-sm font-semibold text-ink">Documentos Fiscais</div>
                <div className="text-xs text-ink-muted">NF-e, NFC-e, NFS-e e devoluções</div>
              </div>
            </Link>
            <Link to="/fiscal/apuration" className="card-panel flex items-center gap-3 p-4 transition hover:border-accent">
              <FileSpreadsheet className="text-accent-strong" size={20} />
              <div>
                <div className="text-sm font-semibold text-ink">Apuração & Guias</div>
                <div className="text-xs text-ink-muted">Períodos, SPED e Financeiro</div>
              </div>
            </Link>
            <Link to="/fiscal/integrations" className="card-panel flex items-center gap-3 p-4 transition hover:border-accent">
              <Workflow className="text-accent-strong" size={20} />
              <div>
                <div className="text-sm font-semibold text-ink">Integrações & Conferência</div>
                <div className="text-xs text-ink-muted">Outbox, divergências e CFOP</div>
              </div>
            </Link>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section
              title="Última Apuração Consolidada"
              actions={
                <Link to="/fiscal/apuration" className="btn-secondary py-1.5 text-xs">
                  Gerenciar apurações
                </Link>
              }
            >
              {!d.latestApuration ? (
                <EmptyState
                  icon={<Scale size={28} />}
                  title="Nenhuma apuração consolidada ainda"
                  hint="Prepare documentos fiscais e execute a apuração do período em Apuração & Períodos."
                />
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas-overlay/40 p-3">
                    <div>
                      <div className="text-sm font-semibold text-ink">
                        Competência {d.latestApuration.period.code} (v{d.latestApuration.version})
                      </div>
                      <div className="text-xs text-ink-muted">
                        {d.latestApuration.documentCount} documento(s) • Executada em {fmtDate(d.latestApuration.executedAt)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-ink-muted">Saldo devedor líquido</div>
                      <div className="text-base font-semibold text-ink tabular-nums">
                        {fmtMoney(d.latestApuration.totalNetPayable)}
                      </div>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Tributo</th>
                          <th className="text-right">Base</th>
                          <th className="text-right">Débitos</th>
                          <th className="text-right">Créditos</th>
                          <th className="text-right">A Recolher</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.latestApuration.lines.map((l) => (
                          <tr key={l.id}>
                            <td className="font-medium">{TAX_TYPE_LABELS[l.taxType] || l.taxType}</td>
                            <td className="text-right tabular-nums">{fmtMoney(l.taxableBase)}</td>
                            <td className="text-right tabular-nums">{fmtMoney(l.debitAmount)}</td>
                            <td className="text-right tabular-nums">{fmtMoney(l.creditAmount)}</td>
                            <td className="text-right font-semibold tabular-nums">{fmtMoney(l.netPayableAmount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Section>

            <Section
              title="Obrigações Tributárias & Guias"
              actions={
                <Link to="/fiscal/apuration" className="btn-secondary py-1.5 text-xs">
                  Ver obrigações
                </Link>
              }
            >
              {d.upcomingObligations.length === 0 ? (
                <EmptyState
                  title="Nenhuma guia pendente"
                  hint="As guias geradas a partir de apurações aparecem aqui com vínculo ao Contas a Pagar."
                />
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Número</th>
                        <th>Tributo</th>
                        <th>Vencimento</th>
                        <th className="text-right">Valor</th>
                        <th>Situação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.upcomingObligations.map((ob) => (
                        <tr key={ob.id}>
                          <td className="font-mono text-xs">{ob.number}</td>
                          <td>{TAX_TYPE_LABELS[ob.taxType] || ob.taxType}</td>
                          <td>{fmtDate(ob.dueDate)}</td>
                          <td className="text-right font-medium tabular-nums">{fmtMoney(ob.amount)}</td>
                          <td>
                            <span className={fiscalStatusBadgeClass(ob.status)}>{ob.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>
          </div>
        </div>
      ) : null}
    </div>
  );
}
