import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { fmtDate, fmtMoney, Pagination, StatusPill } from '../../components/module-ui';
import {
  AccountingEntrySummary,
  AccountingJournalItem,
  AccountingPeriodItem,
  ENTRY_ORIGIN_LABELS,
  ENTRY_STATUS_LABELS,
  useAccountingCompany,
} from './accounting-types';
import { CompanySelector } from './AccountingCompanySelector';

interface EntriesResponse {
  items: AccountingEntrySummary[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export function AccountingEntriesPage() {
  const { hasPermission } = useAuth();
  const { companies, companyId, setCompanyId } = useAccountingCompany();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [periodId, setPeriodId] = useState('');
  const [journalId, setJournalId] = useState('');
  const [originModule, setOriginModule] = useState('');
  const [search, setSearch] = useState('');

  const periodsQ = useQuery({
    queryKey: ['accounting-periods-select', companyId],
    queryFn: () =>
      api<AccountingPeriodItem[]>(`/accounting/periods${companyId ? `?companyId=${companyId}` : ''}`),
    enabled: Boolean(companyId),
  });

  const journalsQ = useQuery({
    queryKey: ['accounting-journals-select', companyId],
    queryFn: () =>
      api<AccountingJournalItem[]>(`/accounting/journals${companyId ? `?companyId=${companyId}` : ''}`),
    enabled: Boolean(companyId),
  });

  const qs = new URLSearchParams();
  if (companyId) qs.set('companyId', companyId);
  qs.set('page', String(page));
  qs.set('pageSize', '20');
  if (status) qs.set('status', status);
  if (periodId) qs.set('periodId', periodId);
  if (journalId) qs.set('journalId', journalId);
  if (originModule) qs.set('originModule', originModule);
  if (search.trim()) qs.set('search', search.trim());

  const q = useQuery({
    queryKey: ['accounting-entries', companyId, page, status, periodId, journalId, originModule, search],
    queryFn: () => api<EntriesResponse>(`/accounting/entries?${qs.toString()}`),
    enabled: Boolean(companyId),
  });

  return (
    <div>
      <PageHeader
        eyebrow="Contabilidade"
        title="Lançamentos Contábeis"
        description="Escrituração em partidas dobradas por competência, com rascunhos editáveis, lançamentos imutáveis e estornos rastreáveis."
        actions={
          <>
            <CompanySelector
              companies={companies}
              companyId={companyId}
              onChange={(id) => {
                setCompanyId(id);
                setPeriodId('');
                setJournalId('');
                setPage(1);
              }}
            />
            {hasPermission('accounting.entries.create') ? (
              <Link className="btn-primary" to="/accounting/entries/new">
                Novo Lançamento
              </Link>
            ) : null}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <div className="w-[11rem]">
          <Select
            size="sm"
            ariaLabel="Filtrar status"
            value={status}
            onChange={(val) => {
              setStatus(val);
              setPage(1);
            }}
            options={[
              { value: '', label: 'Todos os status' },
              ...Object.entries(ENTRY_STATUS_LABELS).map(([k, v]) => ({ value: k, label: v })),
            ]}
          />
        </div>

        <div className="w-[12rem]">
          <Select
            size="sm"
            ariaLabel="Filtrar período"
            value={periodId}
            loading={periodsQ.isLoading}
            onChange={(val) => {
              setPeriodId(val);
              setPage(1);
            }}
            options={[
              { value: '', label: 'Todos os períodos' },
              ...(periodsQ.data || []).map((p) => ({ value: p.id, label: p.code })),
            ]}
          />
        </div>

        <div className="w-[13rem]">
          <Select
            size="sm"
            ariaLabel="Filtrar diário"
            value={journalId}
            loading={journalsQ.isLoading}
            onChange={(val) => {
              setJournalId(val);
              setPage(1);
            }}
            options={[
              { value: '', label: 'Todos os diários' },
              ...(journalsQ.data || []).map((j) => ({ value: j.id, label: `${j.code} — ${j.name}` })),
            ]}
          />
        </div>

        <div className="w-[12rem]">
          <Select
            size="sm"
            ariaLabel="Filtrar origem"
            value={originModule}
            onChange={(val) => {
              setOriginModule(val);
              setPage(1);
            }}
            options={[
              { value: '', label: 'Todas as origens' },
              { value: 'ACCOUNTING', label: 'Contabilidade' },
              { value: 'FINANCE', label: 'Financeiro' },
              { value: 'INVENTORY', label: 'Estoque' },
              { value: 'FULFILLMENT', label: 'Expedição/Vendas' },
              { value: 'PRODUCTION', label: 'Produção' },
              { value: 'LOGISTICS', label: 'Logística' },
            ]}
          />
        </div>

        <input
          type="search"
          className="input max-w-[16rem] py-1.5 text-xs"
          placeholder="Número, histórico ou documento..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && (q.data?.items || []).length === 0 ? (
        <EmptyState
          title="Nenhum lançamento encontrado"
          hint="Crie um lançamento manual ou execute movimentações operacionais integradas."
        />
      ) : null}

      {(q.data?.items || []).length > 0 ? (
        <>
          <div className="table-shell overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-canvas-subtle text-xs text-ink-muted">
                  <th className="px-4 py-2.5">Número</th>
                  <th className="px-4 py-2.5">Competência</th>
                  <th className="px-4 py-2.5">Período</th>
                  <th className="px-4 py-2.5">Diário</th>
                  <th className="px-4 py-2.5">Origem</th>
                  <th className="px-4 py-2.5">Histórico</th>
                  <th className="px-4 py-2.5 text-right">Débito / Crédito</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {q.data!.items.map((item) => (
                  <tr key={item.id} className="border-b border-line/60 hover:bg-canvas-subtle/60">
                    <td className="px-4 py-2 font-mono text-xs">
                      <Link className="text-accent hover:underline" to={`/accounting/entries/${item.id}`}>
                        {item.number}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-xs">{fmtDate(item.competenceDate)}</td>
                    <td className="px-4 py-2 font-mono text-xs">{item.period?.code || '—'}</td>
                    <td className="px-4 py-2 text-xs">{item.journal?.code || '—'}</td>
                    <td className="px-4 py-2 text-xs text-ink-muted">
                      {ENTRY_ORIGIN_LABELS[item.entryOrigin] || item.entryOrigin}
                      {item.sourceModule ? ` · ${item.sourceModule}` : ''}
                    </td>
                    <td className="px-4 py-2 text-xs">
                      <div className="max-w-[22rem] truncate text-ink">{item.memo}</div>
                      {item.sourceDocNumber ? (
                        <div className="text-[11px] text-ink-faint">
                          Doc: {item.sourceDocType} #{item.sourceDocNumber}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-xs">
                      {fmtMoney(item.totalDebit)}
                    </td>
                    <td className="px-4 py-2">
                      <StatusPill status={item.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={q.data?.pagination} onPage={setPage} />
        </>
      ) : null}
    </div>
  );
}
