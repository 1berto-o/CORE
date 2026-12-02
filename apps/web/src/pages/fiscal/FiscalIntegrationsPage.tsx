import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { fmtDateTime, fmtMoney, Section } from '../../components/module-ui';
import { FiscalCompanySelect } from './FiscalCompanySelect';
import {
  fiscalStatusBadgeClass,
  TAX_TYPE_LABELS,
  useFiscalCompany,
} from './fiscal-types';

interface IntegrationRow {
  id: string;
  eventType: string;
  sourceDocType?: string | null;
  sourceDocId?: string | null;
  documentId?: string | null;
  status: string;
  attempts: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  document?: { id: string; number: string; model: string; status: string } | null;
}

interface DivergenceRow {
  id: string;
  code: string;
  sourceDocType: string;
  sourceDocNum?: string | null;
  severity: string;
  description: string;
  status: string;
  createdAt: string;
  period?: { code: string } | null;
}

interface ConferenceReport {
  documentCount: number;
  totalInbound: string;
  totalOutbound: string;
  byCfop: Array<{ cfop: string; count: number; totalNet: string; totalTaxes: string }>;
  byTax: Array<{ taxType: string; taxableBase: string; taxAmount: string; creditAmount: string }>;
}

export function FiscalIntegrationsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { companies, companyId, setCompanyId } = useFiscalCompany();
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const integrationsQ = useQuery({
    queryKey: ['fiscal-integrations', companyId],
    queryFn: () =>
      api<{ data: IntegrationRow[] }>(`/fiscal/integrations?companyId=${companyId}&pageSize=50`),
    enabled: Boolean(companyId) && hasPermission('fiscal.integrations.read'),
  });

  const divergencesQ = useQuery({
    queryKey: ['fiscal-divergences', companyId],
    queryFn: () => api<DivergenceRow[]>(`/fiscal/divergences?companyId=${companyId}`),
    enabled: Boolean(companyId) && hasPermission('fiscal.reports.read'),
  });

  const conferenceQ = useQuery({
    queryKey: ['fiscal-conference', companyId],
    queryFn: () => api<ConferenceReport>(`/fiscal/reports/conference?companyId=${companyId}`),
    enabled: Boolean(companyId) && hasPermission('fiscal.reports.read'),
  });

  const reprocessMut = useMutation({
    mutationFn: (id: string) =>
      api(`/fiscal/integrations/${id}/reprocess`, {
        method: 'POST',
        body: { reason: 'Reprocessamento manual pela console fiscal' },
      }),
    onSuccess: () => {
      setErrMsg(null);
      setMsg('Integração reprocessada.');
      void qc.invalidateQueries({ queryKey: ['fiscal-integrations'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const resolveDivMut = useMutation({
    mutationFn: (id: string) =>
      api(`/fiscal/divergences/${id}/resolve`, {
        method: 'POST',
        body: { status: 'RESOLVED', resolutionNote: 'Conferido e tratado pela equipe fiscal' },
      }),
    onSuccess: () => {
      setErrMsg(null);
      setMsg('Divergência marcada como resolvida.');
      void qc.invalidateQueries({ queryKey: ['fiscal-divergences'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Integrações Outbox, Divergências & Conferência"
        title="Integrações & Auditoria Fiscal"
        description="Acompanhamento de eventos assíncronos de Comercial, Fulfillment, Compras e Estoque, divergências de escrituração e resumo por CFOP e Tributo."
        actions={<FiscalCompanySelect companies={companies} companyId={companyId} onChange={setCompanyId} />}
      />

      {errMsg ? <ErrorBanner message={errMsg} /> : null}
      {msg ? (
        <div className="rounded-lg border border-success/40 bg-success/10 px-4 py-2.5 text-sm text-ink">
          {msg}
        </div>
      ) : null}

      {/* Conference Summary */}
      <Section title="Relatório de Conferência por CFOP e Tributo">
        {conferenceQ.isLoading ? (
          <LoadingBlock />
        ) : conferenceQ.data ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="card-panel p-4">
                <div className="text-xs text-ink-faint">Documentos Validados/Preparados</div>
                <div className="mt-1 text-xl font-semibold text-ink tabular-nums">{conferenceQ.data.documentCount}</div>
              </div>
              <div className="card-panel p-4">
                <div className="text-xs text-ink-faint">Total Saídas</div>
                <div className="mt-1 text-xl font-semibold text-ink tabular-nums">{fmtMoney(conferenceQ.data.totalOutbound)}</div>
              </div>
              <div className="card-panel p-4">
                <div className="text-xs text-ink-faint">Total Entradas</div>
                <div className="mt-1 text-xl font-semibold text-ink tabular-nums">{fmtMoney(conferenceQ.data.totalInbound)}</div>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>CFOP</th>
                      <th className="text-right">Itens</th>
                      <th className="text-right">Base Líquida</th>
                      <th className="text-right">Tributos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {conferenceQ.data.byCfop.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-center text-ink-muted">
                          Sem itens preparados para conferência
                        </td>
                      </tr>
                    ) : (
                      conferenceQ.data.byCfop.map((row) => (
                        <tr key={row.cfop}>
                          <td className="font-mono text-xs font-semibold">{row.cfop}</td>
                          <td className="text-right tabular-nums">{row.count}</td>
                          <td className="text-right tabular-nums">{fmtMoney(row.totalNet)}</td>
                          <td className="text-right font-semibold tabular-nums">{fmtMoney(row.totalTaxes)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Tributo</th>
                      <th className="text-right">Base Calc.</th>
                      <th className="text-right">Imposto</th>
                      <th className="text-right">Crédito</th>
                    </tr>
                  </thead>
                  <tbody>
                    {conferenceQ.data.byTax.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-center text-ink-muted">
                          Sem tributos apurados para conferência
                        </td>
                      </tr>
                    ) : (
                      conferenceQ.data.byTax.map((row) => (
                        <tr key={row.taxType}>
                          <td className="font-medium">{TAX_TYPE_LABELS[row.taxType] || row.taxType}</td>
                          <td className="text-right tabular-nums">{fmtMoney(row.taxableBase)}</td>
                          <td className="text-right font-semibold tabular-nums">{fmtMoney(row.taxAmount)}</td>
                          <td className="text-right tabular-nums">{fmtMoney(row.creditAmount)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
      </Section>

      {/* Divergences */}
      <Section title="Divergências Entre Documentos Fiscais e Operações ERP">
        {divergencesQ.isLoading ? (
          <LoadingBlock />
        ) : (divergencesQ.data || []).length === 0 ? (
          <EmptyState title="Nenhuma divergência detectada" />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Origem</th>
                  <th>Descrição</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(divergencesQ.data || []).map((div) => (
                  <tr key={div.id}>
                    <td className="font-mono text-xs font-semibold">{div.code}</td>
                    <td className="text-xs">
                      {div.sourceDocType} {div.sourceDocNum || ''}
                    </td>
                    <td className="text-xs">{div.description}</td>
                    <td>
                      <span className={fiscalStatusBadgeClass(div.status)}>{div.status}</span>
                    </td>
                    <td className="text-right">
                      {div.status === 'OPEN' && hasPermission('fiscal.apuration.adjust') ? (
                        <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => resolveDivMut.mutate(div.id)}>
                          Resolver
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Outbox Integrations Queue */}
      <Section title="Fila de Integrações Assíncronas (Outbox → Fiscal)">
        {integrationsQ.isLoading ? (
          <LoadingBlock />
        ) : (integrationsQ.data?.data || []).length === 0 ? (
          <EmptyState title="Nenhum evento operacional recebido na fila fiscal ainda" />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Evento</th>
                  <th>Origem</th>
                  <th>Documento Fiscal</th>
                  <th>Tentativas</th>
                  <th>Status</th>
                  <th>Data</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(integrationsQ.data?.data || []).map((row) => (
                  <tr key={row.id}>
                    <td className="font-mono text-xs">{row.eventType}</td>
                    <td className="text-xs">{row.sourceDocType || '—'}</td>
                    <td>
                      {row.document ? (
                        <Link to={`/fiscal/documents/${row.document.id}`} className="font-mono text-xs text-accent-strong hover:underline">
                          {row.document.number}
                        </Link>
                      ) : (
                        <span className="text-xs text-ink-faint">{row.errorMessage || '—'}</span>
                      )}
                    </td>
                    <td className="tabular-nums">{row.attempts}</td>
                    <td>
                      <span className={fiscalStatusBadgeClass(row.status)}>{row.status}</span>
                    </td>
                    <td className="text-xs text-ink-muted">{fmtDateTime(row.createdAt)}</td>
                    <td className="text-right">
                      {row.status === 'FAILED' && hasPermission('fiscal.integrations.manage') ? (
                        <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => reprocessMut.mutate(row.id)}>
                          Reprocessar
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
