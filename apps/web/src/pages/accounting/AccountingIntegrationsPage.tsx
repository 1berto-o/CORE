import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { fmtDateTime, fmtMoney, Pagination, StatusPill, Tabs } from '../../components/module-ui';
import {
  AccountingAccountItem,
  AccountingChartItem,
  AccountingIntegrationItem,
  AccountingJournalItem,
  AccountingPostingRuleItem,
  useAccountingCompany,
} from './accounting-types';
import { CompanySelector } from './AccountingCompanySelector';

type IntTab = 'integrations' | 'rules';

export function AccountingIntegrationsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { companies, companyId, setCompanyId } = useAccountingCompany();
  const [tab, setTab] = useState<IntTab>('integrations');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [showRuleModal, setShowRuleModal] = useState(false);
  const [editingRule, setEditingRule] = useState<AccountingPostingRuleItem | null>(null);
  const [ruleForm, setRuleForm] = useState({
    code: '',
    name: '',
    eventType: 'finance.payable_recognized',
    sourceDocType: '',
    journalId: '',
    debitAccountId: '',
    creditAccountId: '',
    memoTemplate: 'Integração {{docNumber}}',
    priority: 10,
    isActive: true,
    reason: '',
  });

  const integrationsQ = useQuery({
    queryKey: ['accounting-integrations', companyId, statusFilter, page],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (companyId) qs.set('companyId', companyId);
      if (statusFilter) qs.set('status', statusFilter);
      qs.set('page', String(page));
      qs.set('pageSize', '20');
      return api<{
        items: AccountingIntegrationItem[];
        pagination: { page: number; totalPages: number; total: number };
      }>(`/accounting/integrations?${qs.toString()}`);
    },
    enabled: Boolean(companyId) && tab === 'integrations',
  });

  const rulesQ = useQuery({
    queryKey: ['accounting-posting-rules', companyId],
    queryFn: () =>
      api<AccountingPostingRuleItem[]>(
        `/accounting/posting-rules${companyId ? `?companyId=${companyId}` : ''}`,
      ),
    enabled: Boolean(companyId),
  });

  const chartsQ = useQuery({
    queryKey: ['accounting-charts-rules', companyId],
    queryFn: () =>
      api<AccountingChartItem[]>(`/accounting/charts${companyId ? `?companyId=${companyId}` : ''}`),
    enabled: Boolean(companyId),
  });
  const defaultChartId =
    (chartsQ.data || []).find((c) => !c.isTemplate && c.isDefault)?.id ||
    (chartsQ.data || [])[0]?.id ||
    '';

  const accountsQ = useQuery({
    queryKey: ['accounting-accounts-rules', defaultChartId],
    queryFn: () => api<AccountingAccountItem[]>(`/accounting/charts/${defaultChartId}/accounts`),
    enabled: Boolean(defaultChartId),
  });

  const journalsQ = useQuery({
    queryKey: ['accounting-journals-rules', companyId],
    queryFn: () =>
      api<AccountingJournalItem[]>(`/accounting/journals${companyId ? `?companyId=${companyId}` : ''}`),
    enabled: Boolean(companyId),
  });

  const reprocessMut = useMutation({
    mutationFn: (id: string) =>
      api(`/accounting/integrations/${id}/reprocess`, {
        method: 'POST',
        body: { reason: 'Reprocessamento manual via console contábil' },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounting-integrations'] });
      qc.invalidateQueries({ queryKey: ['accounting-entries'] });
    },
  });

  const batchReprocessMut = useMutation({
    mutationFn: () =>
      api(`/accounting/integrations/process-pending${companyId ? `?companyId=${companyId}` : ''}`, {
        method: 'POST',
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounting-integrations'] }),
  });

  const ignoreMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api(`/accounting/integrations/${id}/ignore`, { method: 'POST', body: { reason } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounting-integrations'] }),
  });

  const saveRuleMut = useMutation({
    mutationFn: () => {
      if (editingRule) {
        return api(`/accounting/posting-rules/${editingRule.id}`, {
          method: 'PATCH',
          body: {
            name: ruleForm.name,
            sourceDocType: ruleForm.sourceDocType || null,
            journalId: ruleForm.journalId,
            debitAccountId: ruleForm.debitAccountId,
            creditAccountId: ruleForm.creditAccountId,
            memoTemplate: ruleForm.memoTemplate,
            priority: Number(ruleForm.priority),
            isActive: ruleForm.isActive,
            reason: ruleForm.reason || undefined,
          },
        });
      }
      return api('/accounting/posting-rules', {
        method: 'POST',
        body: {
          companyId: companyId || undefined,
          chartId: defaultChartId,
          journalId: ruleForm.journalId,
          code: ruleForm.code,
          name: ruleForm.name,
          eventType: ruleForm.eventType,
          sourceDocType: ruleForm.sourceDocType || undefined,
          debitAccountId: ruleForm.debitAccountId,
          creditAccountId: ruleForm.creditAccountId,
          memoTemplate: ruleForm.memoTemplate,
          priority: Number(ruleForm.priority),
          isActive: ruleForm.isActive,
          reason: ruleForm.reason || undefined,
        },
      });
    },
    onSuccess: () => {
      setShowRuleModal(false);
      setEditingRule(null);
      qc.invalidateQueries({ queryKey: ['accounting-posting-rules'] });
    },
  });

  const analyticalAccounts = (accountsQ.data || []).filter(
    (a) => a.isAnalytical && a.status === 'ACTIVE',
  );
  const canManage = hasPermission('accounting.integrations.manage');
  const canReprocess = hasPermission('accounting.integrations.reprocess');

  const openNewRule = () => {
    setEditingRule(null);
    setRuleForm({
      code: '',
      name: '',
      eventType: 'finance.payable_recognized',
      sourceDocType: '',
      journalId: (journalsQ.data || [])[0]?.id || '',
      debitAccountId: analyticalAccounts[0]?.id || '',
      creditAccountId: analyticalAccounts[1]?.id || analyticalAccounts[0]?.id || '',
      memoTemplate: 'Contabilização {{docNumber}}',
      priority: 10,
      isActive: true,
      reason: '',
    });
    setShowRuleModal(true);
  };

  const openEditRule = (r: AccountingPostingRuleItem) => {
    setEditingRule(r);
    setRuleForm({
      code: r.code,
      name: r.name,
      eventType: r.eventType,
      sourceDocType: r.sourceDocType || '',
      journalId: r.journalId,
      debitAccountId: r.debitAccountId,
      creditAccountId: r.creditAccountId,
      memoTemplate: r.memoTemplate,
      priority: r.priority,
      isActive: r.isActive,
      reason: '',
    });
    setShowRuleModal(true);
  };

  return (
    <div>
      <PageHeader
        eyebrow="Contabilidade"
        title="Regras & Integrações Automáticas"
        description="Configuração de regras de contabilização por evento operacional e monitoramento de pendências com reprocessamento seguro."
        actions={
          <>
            <CompanySelector companies={companies} companyId={companyId} onChange={setCompanyId} />
            {tab === 'integrations' && canReprocess ? (
              <button
                type="button"
                className="btn-secondary"
                disabled={batchReprocessMut.isPending}
                onClick={() => batchReprocessMut.mutate()}
              >
                {batchReprocessMut.isPending ? 'Reprocessando...' : 'Reprocessar Pendências'}
              </button>
            ) : null}
            {tab === 'rules' && canManage ? (
              <button type="button" className="btn-primary" onClick={openNewRule}>
                Nova Regra
              </button>
            ) : null}
          </>
        }
      />

      <Tabs<IntTab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'integrations', label: 'Pendências & Log de Integração' },
          { id: 'rules', label: 'Regras de Contabilização', count: rulesQ.data?.length },
        ]}
      />

      {tab === 'integrations' ? (
        <>
          <div className="mb-4 flex gap-2">
            <select
              className="input max-w-[13rem] py-1.5 text-xs"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Todos os status</option>
              <option value="FAILED">Com falha</option>
              <option value="PENDING">Pendente</option>
              <option value="RETRY">Aguardando retry</option>
              <option value="PROCESSED">Processado</option>
              <option value="IGNORED">Ignorado</option>
            </select>
          </div>

          <ErrorBanner message={integrationsQ.isError ? queryErrorMessage(integrationsQ.error) : null} />
          <ErrorBanner message={reprocessMut.isError ? queryErrorMessage(reprocessMut.error) : null} />
          {integrationsQ.isLoading ? <LoadingBlock /> : null}
          {!integrationsQ.isLoading && (integrationsQ.data?.items || []).length === 0 ? (
            <EmptyState title="Nenhuma integração encontrada" />
          ) : null}

          {(integrationsQ.data?.items || []).length > 0 ? (
            <>
              <div className="table-shell overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line bg-canvas-subtle text-ink-muted">
                      <th className="px-3 py-2">Data</th>
                      <th className="px-3 py-2">Evento / Origem</th>
                      <th className="px-3 py-2">Regra</th>
                      <th className="px-3 py-2">Lançamento Gerado</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Detalhe / Erro</th>
                      <th className="px-3 py-2 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {integrationsQ.data!.items.map((item) => (
                      <tr key={item.id} className="border-b border-line/60">
                        <td className="px-3 py-2">{fmtDateTime(item.createdAt)}</td>
                        <td className="px-3 py-2">
                          <div className="font-mono font-medium">{item.eventType}</div>
                          <div className="text-[11px] text-ink-faint">
                            {item.sourceDocType || item.aggregateType} · Tentativas: {item.attempts}
                          </div>
                        </td>
                        <td className="px-3 py-2">{item.rule?.code || '—'}</td>
                        <td className="px-3 py-2">
                          {item.entry ? (
                            <Link className="font-mono text-accent hover:underline" to={`/accounting/entries/${item.entry.id}`}>
                              {item.entry.number} ({fmtMoney(item.entry.totalDebit)})
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <StatusPill status={item.status} />
                        </td>
                        <td className="px-3 py-2 max-w-[18rem] text-ink-muted">
                          {item.errorCode ? `${item.errorCode}: ` : ''}
                          {item.errorMessage || '—'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="flex justify-end gap-1.5">
                            {item.status !== 'PROCESSED' && canReprocess ? (
                              <button
                                type="button"
                                className="btn-secondary px-2 py-1 text-xs"
                                onClick={() => reprocessMut.mutate(item.id)}
                              >
                                Reprocessar
                              </button>
                            ) : null}
                            {item.status !== 'PROCESSED' && item.status !== 'IGNORED' && canManage ? (
                              <button
                                type="button"
                                className="btn-secondary px-2 py-1 text-xs text-ink-muted"
                                onClick={() => {
                                  const reason = window.prompt('Justificativa para ignorar integração:');
                                  if (reason?.trim()) ignoreMut.mutate({ id: item.id, reason });
                                }}
                              >
                                Ignorar
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination meta={integrationsQ.data?.pagination} onPage={setPage} />
            </>
          ) : null}
        </>
      ) : (
        <>
          <ErrorBanner message={rulesQ.isError ? queryErrorMessage(rulesQ.error) : null} />
          {rulesQ.isLoading ? <LoadingBlock /> : null}
          {!rulesQ.isLoading && (rulesQ.data || []).length === 0 ? (
            <EmptyState title="Nenhuma regra contábil cadastrada" />
          ) : null}
          {(rulesQ.data || []).length > 0 ? (
            <div className="table-shell overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-canvas-subtle text-ink-muted">
                    <th className="px-3 py-2">Código</th>
                    <th className="px-3 py-2">Nome</th>
                    <th className="px-3 py-2">Evento / Origem</th>
                    <th className="px-3 py-2">Diário</th>
                    <th className="px-3 py-2">Débito</th>
                    <th className="px-3 py-2">Crédito</th>
                    <th className="px-3 py-2">Versão</th>
                    <th className="px-3 py-2">Ativa</th>
                    <th className="px-3 py-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {(rulesQ.data || []).map((r) => (
                    <tr key={r.id} className="border-b border-line/60">
                      <td className="px-3 py-2 font-mono">{r.code}</td>
                      <td className="px-3 py-2 font-medium">{r.name}</td>
                      <td className="px-3 py-2 font-mono">
                        {r.eventType}
                        {r.sourceDocType ? ` (${r.sourceDocType})` : ''}
                      </td>
                      <td className="px-3 py-2">{r.journal?.code || '—'}</td>
                      <td className="px-3 py-2">
                        {r.debitAccount ? `${r.debitAccount.code} ${r.debitAccount.name}` : '—'}
                      </td>
                      <td className="px-3 py-2">
                        {r.creditAccount ? `${r.creditAccount.code} ${r.creditAccount.name}` : '—'}
                      </td>
                      <td className="px-3 py-2">v{r.version}</td>
                      <td className="px-3 py-2">
                        <StatusPill status={r.isActive ? 'ACTIVE' : 'INACTIVE'} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        {canManage ? (
                          <button
                            type="button"
                            className="btn-secondary px-2 py-1 text-xs"
                            onClick={() => openEditRule(r)}
                          >
                            Editar
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      )}

      <Modal
        open={showRuleModal}
        onClose={() => setShowRuleModal(false)}
        title={editingRule ? `Editar Regra ${editingRule.code}` : 'Nova Regra de Contabilização'}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveRuleMut.mutate();
          }}
          className="space-y-3"
        >
          <ErrorBanner message={saveRuleMut.isError ? queryErrorMessage(saveRuleMut.error) : null} />
          {!editingRule ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Código</label>
                <input
                  className="input"
                  required
                  value={ruleForm.code}
                  onChange={(e) => setRuleForm((f) => ({ ...f, code: e.target.value }))}
                />
              </div>
              <div>
                <label className="label">Evento de Origem</label>
                <input
                  className="input"
                  required
                  value={ruleForm.eventType}
                  onChange={(e) => setRuleForm((f) => ({ ...f, eventType: e.target.value }))}
                />
              </div>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Nome</label>
              <input
                className="input"
                required
                value={ruleForm.name}
                onChange={(e) => setRuleForm((f) => ({ ...f, name: e.target.value }))}
              />
            </div>
            <div>
              <label className="label">Tipo Documento Origem (Opcional)</label>
              <input
                className="input"
                value={ruleForm.sourceDocType}
                onChange={(e) => setRuleForm((f) => ({ ...f, sourceDocType: e.target.value }))}
                placeholder="GOODS_RECEIPT, SHIPMENT..."
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Diário</label>
              <select
                className="input"
                required
                value={ruleForm.journalId}
                onChange={(e) => setRuleForm((f) => ({ ...f, journalId: e.target.value }))}
              >
                {(journalsQ.data || []).map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.code} — {j.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Prioridade</label>
              <input
                type="number"
                className="input"
                value={ruleForm.priority}
                onChange={(e) => setRuleForm((f) => ({ ...f, priority: Number(e.target.value) }))}
              />
            </div>
          </div>
          <div>
            <label className="label">Conta de Débito (Analítica)</label>
            <select
              className="input"
              required
              value={ruleForm.debitAccountId}
              onChange={(e) => setRuleForm((f) => ({ ...f, debitAccountId: e.target.value }))}
            >
              {analyticalAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Conta de Crédito (Analítica)</label>
            <select
              className="input"
              required
              value={ruleForm.creditAccountId}
              onChange={(e) => setRuleForm((f) => ({ ...f, creditAccountId: e.target.value }))}
            >
              {analyticalAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Modelo de Histórico</label>
            <input
              className="input"
              required
              value={ruleForm.memoTemplate}
              onChange={(e) => setRuleForm((f) => ({ ...f, memoTemplate: e.target.value }))}
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={ruleForm.isActive}
              onChange={(e) => setRuleForm((f) => ({ ...f, isActive: e.target.checked }))}
            />
            Regra Ativa
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setShowRuleModal(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={saveRuleMut.isPending}>
              {saveRuleMut.isPending ? 'Salvando...' : 'Salvar Regra'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
