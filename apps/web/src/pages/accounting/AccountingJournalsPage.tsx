import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { StatusPill } from '../../components/module-ui';
import {
  AccountingJournalItem,
  useAccountingCompany,
} from './accounting-types';
import { CompanySelector } from './AccountingCompanySelector';

const JOURNAL_TYPES = [
  ['GENERAL', 'Geral'],
  ['FINANCE', 'Financeiro'],
  ['SALES', 'Comercial'],
  ['PURCHASING', 'Compras'],
  ['INVENTORY', 'Estoque'],
  ['PRODUCTION', 'Produção'],
  ['LOGISTICS', 'Logística'],
  ['CLOSING', 'Encerramento'],
  ['ADJUSTMENT', 'Ajustes'],
] as const;

export function AccountingJournalsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { companies, companyId, setCompanyId } = useAccountingCompany();
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    code: '',
    name: '',
    journalType: 'GENERAL',
    description: '',
  });

  const q = useQuery({
    queryKey: ['accounting-journals', companyId],
    queryFn: () =>
      api<AccountingJournalItem[]>(
        `/accounting/journals${companyId ? `?companyId=${companyId}` : ''}`,
      ),
    enabled: Boolean(companyId),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api('/accounting/journals', {
        method: 'POST',
        body: { companyId: companyId || undefined, ...form },
      }),
    onSuccess: () => {
      setShowModal(false);
      setForm({ code: '', name: '', journalType: 'GENERAL', description: '' });
      qc.invalidateQueries({ queryKey: ['accounting-journals'] });
    },
  });

  const toggleMut = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api(`/accounting/journals/${id}`, { method: 'PATCH', body: { isActive } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['accounting-journals'] }),
  });

  const canManage = hasPermission('accounting.journals.manage');

  return (
    <div>
      <PageHeader
        eyebrow="Contabilidade"
        title="Diários Contábeis"
        description="Organização dos livros diários por origem operacional e natureza de escrituração."
        actions={
          <>
            <CompanySelector companies={companies} companyId={companyId} onChange={setCompanyId} />
            {canManage ? (
              <button type="button" className="btn-primary" onClick={() => setShowModal(true)}>
                Novo Diário
              </button>
            ) : null}
          </>
        }
      />

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      <ErrorBanner message={toggleMut.isError ? queryErrorMessage(toggleMut.error) : null} />

      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && (q.data || []).length === 0 ? <EmptyState title="Nenhum diário cadastrado" /> : null}

      {(q.data || []).length > 0 ? (
        <div className="table-shell overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-canvas-subtle text-xs text-ink-muted">
                <th className="px-4 py-2.5">Código</th>
                <th className="px-4 py-2.5">Nome</th>
                <th className="px-4 py-2.5">Tipo</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(q.data || []).map((j) => (
                <tr key={j.id} className="border-b border-line/60">
                  <td className="px-4 py-2.5 font-mono text-xs">{j.code}</td>
                  <td className="px-4 py-2.5 font-medium">{j.name}</td>
                  <td className="px-4 py-2.5 text-xs text-ink-muted">{j.journalType}</td>
                  <td className="px-4 py-2.5">
                    <StatusPill status={j.status} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {canManage ? (
                      <button
                        type="button"
                        className="btn-secondary px-2 py-1 text-xs"
                        onClick={() =>
                          toggleMut.mutate({ id: j.id, isActive: j.status !== 'ACTIVE' })
                        }
                      >
                        {j.status === 'ACTIVE' ? 'Inativar' : 'Ativar'}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={showModal} onClose={() => setShowModal(false)} title="Novo Diário Contábil">
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            createMut.mutate();
          }}
          className="space-y-3"
        >
          <ErrorBanner message={createMut.isError ? queryErrorMessage(createMut.error) : null} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Código</label>
              <input
                className="input"
                required
                value={form.code}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                placeholder="AJU"
              />
            </div>
            <div>
              <label className="label">Tipo</label>
              <select
                className="input"
                value={form.journalType}
                onChange={(e) => setForm((f) => ({ ...f, journalType: e.target.value }))}
              >
                {JOURNAL_TYPES.map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="label">Nome</label>
            <input
              className="input"
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Diário de Ajustes"
            />
          </div>
          <div>
            <label className="label">Descrição</label>
            <input
              className="input"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={createMut.isPending}>
              {createMut.isPending ? 'Salvando...' : 'Criar Diário'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
