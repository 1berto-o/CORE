import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { StatusPill } from '../../components/module-ui';
import {
  ACCOUNT_TYPE_LABELS,
  AccountingAccountItem,
  AccountingChartItem,
  useAccountingCompany,
} from './accounting-types';
import { CompanySelector } from './AccountingCompanySelector';

export function AccountingChartsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { companies, companyId, setCompanyId } = useAccountingCompany();
  const [selectedChartId, setSelectedChartId] = useState('');
  const [search, setSearch] = useState('');

  const [showClone, setShowClone] = useState(false);
  const [cloneCode, setCloneCode] = useState('');
  const [cloneName, setCloneName] = useState('');

  const [showAccountModal, setShowAccountModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountingAccountItem | null>(null);
  const [accForm, setAccForm] = useState({
    code: '',
    name: '',
    parentId: '',
    accountType: 'EXPENSE',
    nature: 'DEBIT' as 'DEBIT' | 'CREDIT',
    isAnalytical: true,
    allowsCostCenter: false,
    allowsProject: false,
    dreGroup: '',
    balanceGroup: '',
  });

  const chartsQ = useQuery({
    queryKey: ['accounting-charts', companyId],
    queryFn: () =>
      api<AccountingChartItem[]>(`/accounting/charts${companyId ? `?companyId=${companyId}` : ''}`),
    enabled: Boolean(companyId),
  });

  useEffect(() => {
    const charts = chartsQ.data || [];
    if (charts.length > 0 && (!selectedChartId || !charts.some((c) => c.id === selectedChartId))) {
      const def = charts.find((c) => !c.isTemplate && c.isDefault) || charts[0];
      setSelectedChartId(def.id);
    }
  }, [chartsQ.data, selectedChartId]);

  const accountsQ = useQuery({
    queryKey: ['accounting-accounts', selectedChartId, search],
    queryFn: () =>
      api<AccountingAccountItem[]>(
        `/accounting/charts/${selectedChartId}/accounts${search ? `?search=${encodeURIComponent(search)}` : ''}`,
      ),
    enabled: Boolean(selectedChartId),
  });

  const cloneMut = useMutation({
    mutationFn: () =>
      api('/accounting/charts/clone', {
        method: 'POST',
        body: {
          companyId: companyId || undefined,
          sourceChartId: selectedChartId,
          code: cloneCode,
          name: cloneName,
          isDefault: false,
        },
      }),
    onSuccess: () => {
      setShowClone(false);
      setCloneCode('');
      setCloneName('');
      qc.invalidateQueries({ queryKey: ['accounting-charts'] });
    },
  });

  const saveAccountMut = useMutation({
    mutationFn: () => {
      if (editingAccount) {
        return api(`/accounting/accounts/${editingAccount.id}`, {
          method: 'PATCH',
          body: {
            name: accForm.name,
            parentId: accForm.parentId || null,
            accountType: accForm.accountType,
            nature: accForm.nature,
            isAnalytical: accForm.isAnalytical,
            allowsCostCenter: accForm.allowsCostCenter,
            allowsProject: accForm.allowsProject,
            dreGroup: accForm.dreGroup || null,
            balanceGroup: accForm.balanceGroup || null,
          },
        });
      }
      return api('/accounting/accounts', {
        method: 'POST',
        body: {
          chartId: selectedChartId,
          parentId: accForm.parentId || null,
          code: accForm.code,
          name: accForm.name,
          accountType: accForm.accountType,
          nature: accForm.nature,
          isAnalytical: accForm.isAnalytical,
          allowsCostCenter: accForm.allowsCostCenter,
          allowsProject: accForm.allowsProject,
          dreGroup: accForm.dreGroup || undefined,
          balanceGroup: accForm.balanceGroup || undefined,
        },
      });
    },
    onSuccess: () => {
      setShowAccountModal(false);
      setEditingAccount(null);
      qc.invalidateQueries({ queryKey: ['accounting-accounts'] });
      qc.invalidateQueries({ queryKey: ['accounting-charts'] });
    },
  });

  const toggleStatusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'INACTIVE' }) =>
      api(`/accounting/accounts/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounting-accounts'] }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api(`/accounting/accounts/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounting-accounts'] }),
  });

  const openNewAccount = () => {
    setEditingAccount(null);
    setAccForm({
      code: '',
      name: '',
      parentId: '',
      accountType: 'EXPENSE',
      nature: 'DEBIT',
      isAnalytical: true,
      allowsCostCenter: true,
      allowsProject: false,
      dreGroup: '',
      balanceGroup: '',
    });
    setShowAccountModal(true);
  };

  const openEditAccount = (acc: AccountingAccountItem) => {
    setEditingAccount(acc);
    setAccForm({
      code: acc.code,
      name: acc.name,
      parentId: acc.parentId || '',
      accountType: acc.accountType,
      nature: acc.nature,
      isAnalytical: acc.isAnalytical,
      allowsCostCenter: acc.allowsCostCenter,
      allowsProject: acc.allowsProject,
      dreGroup: acc.dreGroup || '',
      balanceGroup: acc.balanceGroup || '',
    });
    setShowAccountModal(true);
  };

  const syntheticParents = (accountsQ.data || []).filter((a) => !a.isAnalytical);
  const canManageCharts = hasPermission('accounting.charts.manage');
  const canManageAccounts = hasPermission('accounting.accounts.manage');

  return (
    <div>
      <PageHeader
        eyebrow="Contabilidade"
        title="Plano de Contas"
        description="Estrutura hierárquica sintética e analítica com natureza de saldo, classificação DRE/Balanço e controle anti-ciclo."
        actions={
          <>
            <CompanySelector companies={companies} companyId={companyId} onChange={setCompanyId} />
            {canManageCharts && selectedChartId ? (
              <button type="button" className="btn-secondary" onClick={() => setShowClone(true)}>
                Clonar Plano
              </button>
            ) : null}
            {canManageAccounts && selectedChartId ? (
              <button type="button" className="btn-primary" onClick={openNewAccount}>
                Nova Conta Contábil
              </button>
            ) : null}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select
          className="input max-w-[22rem] py-1.5 text-xs"
          value={selectedChartId}
          onChange={(e) => setSelectedChartId(e.target.value)}
          aria-label="Selecionar plano de contas"
        >
          {(chartsQ.data || []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} — {c.name} {c.isTemplate ? '(Modelo)' : c.isDefault ? '(Padrão)' : ''} ({c._count?.accounts ?? 0})
            </option>
          ))}
        </select>

        <input
          type="search"
          className="input max-w-[18rem] py-1.5 text-xs"
          placeholder="Buscar código ou nome da conta..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <ErrorBanner message={chartsQ.isError ? queryErrorMessage(chartsQ.error) : null} />
      <ErrorBanner message={accountsQ.isError ? queryErrorMessage(accountsQ.error) : null} />
      <ErrorBanner message={toggleStatusMut.isError ? queryErrorMessage(toggleStatusMut.error) : null} />
      <ErrorBanner message={deleteMut.isError ? queryErrorMessage(deleteMut.error) : null} />

      {accountsQ.isLoading ? <LoadingBlock /> : null}
      {!accountsQ.isLoading && (accountsQ.data || []).length === 0 ? (
        <EmptyState title="Nenhuma conta encontrada neste plano" />
      ) : null}

      {(accountsQ.data || []).length > 0 ? (
        <div className="table-shell overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-canvas-subtle text-xs text-ink-muted">
                <th className="px-4 py-2.5">Código</th>
                <th className="px-4 py-2.5">Conta Contábil</th>
                <th className="px-4 py-2.5">Tipo</th>
                <th className="px-4 py-2.5">Natureza</th>
                <th className="px-4 py-2.5">Classe</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(accountsQ.data || []).map((acc) => (
                <tr key={acc.id} className="border-b border-line/60 hover:bg-canvas-subtle/60">
                  <td className="px-4 py-2 font-mono text-xs text-ink">{acc.code}</td>
                  <td className="px-4 py-2">
                    <div
                      style={{ paddingLeft: `${Math.max(0, (acc.level - 1) * 16)}px` }}
                      className={!acc.isAnalytical ? 'font-semibold text-ink' : 'text-ink'}
                    >
                      <Link to={`/accounting/accounts/${acc.id}`} className="hover:text-accent hover:underline">
                        {acc.name}
                      </Link>
                    </div>
                  </td>
                  <td className="px-4 py-2 text-xs text-ink-muted">
                    {ACCOUNT_TYPE_LABELS[acc.accountType] || acc.accountType}
                  </td>
                  <td className="px-4 py-2 text-xs">
                    {acc.nature === 'DEBIT' ? 'Devedora (D)' : 'Credora (C)'}
                  </td>
                  <td className="px-4 py-2 text-xs">
                    <span className={acc.isAnalytical ? 'badge-active' : 'badge-neutral'}>
                      {acc.isAnalytical ? 'Analítica' : 'Sintética'}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <StatusPill status={acc.status} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <div className="flex justify-end gap-1.5">
                      <Link className="btn-secondary px-2 py-1 text-xs" to={`/accounting/accounts/${acc.id}`}>
                        Detalhes
                      </Link>
                      {canManageAccounts ? (
                        <>
                          <button
                            type="button"
                            className="btn-secondary px-2 py-1 text-xs"
                            onClick={() => openEditAccount(acc)}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="btn-secondary px-2 py-1 text-xs"
                            onClick={() =>
                              toggleStatusMut.mutate({
                                id: acc.id,
                                status: acc.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                              })
                            }
                          >
                            {acc.status === 'ACTIVE' ? 'Inativar' : 'Ativar'}
                          </button>
                          {(acc._count?.entryLines ?? 0) === 0 && (acc._count?.children ?? 0) === 0 ? (
                            <button
                              type="button"
                              className="btn-secondary px-2 py-1 text-xs text-danger"
                              onClick={() => {
                                if (window.confirm(`Excluir conta ${acc.code} - ${acc.name}?`)) {
                                  deleteMut.mutate(acc.id);
                                }
                              }}
                            >
                              Excluir
                            </button>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={showClone} onClose={() => setShowClone(false)} title="Clonar Plano de Contas">
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            cloneMut.mutate();
          }}
          className="space-y-3"
        >
          <ErrorBanner message={cloneMut.isError ? queryErrorMessage(cloneMut.error) : null} />
          <div>
            <label className="label">Código do Novo Plano</label>
            <input
              className="input"
              required
              value={cloneCode}
              onChange={(e) => setCloneCode(e.target.value)}
              placeholder="PC-CUSTOM-2026"
            />
          </div>
          <div>
            <label className="label">Nome</label>
            <input
              className="input"
              required
              value={cloneName}
              onChange={(e) => setCloneName(e.target.value)}
              placeholder="Plano de Contas Personalizado"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setShowClone(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={cloneMut.isPending}>
              {cloneMut.isPending ? 'Clonando...' : 'Clonar Plano'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={showAccountModal}
        onClose={() => setShowAccountModal(false)}
        title={editingAccount ? `Editar Conta ${editingAccount.code}` : 'Nova Conta Contábil'}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveAccountMut.mutate();
          }}
          className="space-y-3"
        >
          <ErrorBanner message={saveAccountMut.isError ? queryErrorMessage(saveAccountMut.error) : null} />
          {!editingAccount ? (
            <div>
              <label className="label">Código Contábil</label>
              <input
                className="input"
                required
                value={accForm.code}
                onChange={(e) => setAccForm((f) => ({ ...f, code: e.target.value }))}
                placeholder="4.2.02.002"
              />
            </div>
          ) : null}
          <div>
            <label className="label">Nome da Conta</label>
            <input
              className="input"
              required
              value={accForm.name}
              onChange={(e) => setAccForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div>
            <label className="label">Conta Pai (Sintética)</label>
            <select
              className="input"
              value={accForm.parentId}
              onChange={(e) => setAccForm((f) => ({ ...f, parentId: e.target.value }))}
            >
              <option value="">(Raiz — Nível 1)</option>
              {syntheticParents
                .filter((p) => p.id !== editingAccount?.id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Tipo</label>
              <select
                className="input"
                value={accForm.accountType}
                onChange={(e) => setAccForm((f) => ({ ...f, accountType: e.target.value }))}
              >
                {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Natureza</label>
              <select
                className="input"
                value={accForm.nature}
                onChange={(e) =>
                  setAccForm((f) => ({ ...f, nature: e.target.value as 'DEBIT' | 'CREDIT' }))
                }
              >
                <option value="DEBIT">Devedora (D)</option>
                <option value="CREDIT">Credora (C)</option>
              </select>
            </div>
          </div>
          <div className="flex flex-wrap gap-4 pt-1 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={accForm.isAnalytical}
                onChange={(e) => setAccForm((f) => ({ ...f, isAnalytical: e.target.checked }))}
              />
              Conta Analítica (recebe lançamentos)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={accForm.allowsCostCenter}
                onChange={(e) => setAccForm((f) => ({ ...f, allowsCostCenter: e.target.checked }))}
              />
              Aceita Centro de Custo
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setShowAccountModal(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={saveAccountMut.isPending}>
              {saveAccountMut.isPending ? 'Salvando...' : 'Salvar Conta'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
