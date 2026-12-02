import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Edit3, GitFork, History } from 'lucide-react';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { Select } from '../../components/Select';
import { ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { formatDateTimeBr, formatStatusBadge, PlatformModuleItem } from './control-plane-types';

export function ControlPlaneCatalogPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<'ACTIVE' | 'DEPRECATED' | 'DISABLED'>('ACTIVE');
  const [editDeps, setEditDeps] = useState<string[]>([]);
  const [editReason, setEditReason] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['cp-modules'],
    queryFn: () => api<PlatformModuleItem[]>('/control-plane/modules'),
  });

  const detailQuery = useQuery({
    queryKey: ['cp-module', selectedCode],
    enabled: Boolean(selectedCode),
    queryFn: () => api<PlatformModuleItem>(`/control-plane/modules/${selectedCode}`),
  });

  const updateMut = useMutation({
    mutationFn: (payload: {
      code: string;
      status: 'ACTIVE' | 'DEPRECATED' | 'DISABLED';
      dependencyCodes: string[];
      reason?: string;
    }) =>
      api(`/control-plane/modules/${payload.code}`, {
        method: 'PATCH',
        body: {
          status: payload.status,
          dependencyCodes: payload.dependencyCodes,
          reason: payload.reason || undefined,
        },
      }),
    onSuccess: (_, vars) => {
      setFeedback(`Módulo ${vars.code} atualizado no catálogo sem alterar dados operacionais.`);
      setSelectedCode(null);
      qc.invalidateQueries({ queryKey: ['cp-modules'] });
      qc.invalidateQueries({ queryKey: ['cp-module', vars.code] });
      qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
  });

  const filtered = useMemo(() => {
    const rows = listQuery.data ?? [];
    return rows.filter((m) => {
      if (categoryFilter && m.category !== categoryFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          m.code.toLowerCase().includes(q) ||
          m.name.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [listQuery.data, search, categoryFilter]);

  function openDetail(mod: PlatformModuleItem) {
    setSelectedCode(mod.code);
    setEditStatus(mod.status);
    setEditDeps(mod.dependencies.map((d) => d.code));
    setEditReason('');
  }

  function toggleDep(code: string) {
    setEditDeps((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  }

  const allModules = listQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Catálogo & Dependências"
        title="Catálogo de Produtos e Módulos"
        description="Módulos empresariais reais do CORE, funcionalidades expostas, compatibilidade mínima de versão e grafo acíclico de dependências."
      />

      {feedback ? (
        <div className="flex items-center gap-2 rounded-lg border border-success/35 bg-success/10 px-4 py-2.5 text-sm text-success">
          <CheckCircle2 size={16} />
          <span>{feedback}</span>
        </div>
      ) : null}
      {listQuery.error ? <ErrorBanner message={queryErrorMessage(listQuery.error)} /> : null}
      {updateMut.error ? <ErrorBanner message={queryErrorMessage(updateMut.error)} /> : null}

      <div className="card-panel flex flex-wrap items-center gap-3 p-4">
        <input
          type="search"
          className="input max-w-xs"
          placeholder="Buscar código ou módulo..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="min-w-[200px]">
          <Select
            ariaLabel="Filtrar por categoria"
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              { value: '', label: 'Todas as categorias' },
              { value: 'CORE', label: 'Núcleo (CORE)' },
              { value: 'COMMERCIAL', label: 'Comercial & CRM' },
              { value: 'OPERATIONS', label: 'Operações' },
              { value: 'FINANCE_ACCOUNTING', label: 'Financeiro & Fiscal' },
              { value: 'PEOPLE', label: 'Pessoas (RH)' },
              { value: 'GOVERNANCE', label: 'Governança & BPM' },
              { value: 'INTEGRATION_BI', label: 'Integrações & BI' },
            ]}
          />
        </div>
      </div>

      {listQuery.isLoading ? (
        <LoadingBlock label="Carregando catálogo de módulos..." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((mod) => {
            const badge = formatStatusBadge(mod.status);
            return (
              <div key={mod.id} className="card-panel flex flex-col justify-between p-5">
                <div>
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                        {mod.code}
                      </span>
                      <h3 className="text-base font-semibold text-ink">{mod.name}</h3>
                    </div>
                    <span className={badge.cls}>{badge.label}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-muted">{mod.description}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {mod.dependencies.length === 0 ? (
                      <span className="badge-neutral">Sem dependências</span>
                    ) : (
                      mod.dependencies.map((d) => (
                        <span key={d.code} className="badge-neutral">
                          req: {d.code}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-line/70 pt-3 text-xs text-ink-muted">
                  <span>Min CORE v{mod.minCoreVersion}</span>
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1 text-xs"
                    onClick={() => openDetail(mod)}
                  >
                    <Edit3 size={13} />
                    Detalhes / Editar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(selectedCode)}
        title={`Módulo ${selectedCode ?? ''}`}
        size="lg"
        onClose={() => setSelectedCode(null)}
      >
        {detailQuery.isLoading ? (
          <LoadingBlock label="Carregando detalhes..." />
        ) : detailQuery.data ? (
          <div className="space-y-5">
            <div className="rounded-lg border border-line/80 bg-canvas-subtle p-3 text-xs text-ink-muted">
              <strong className="text-ink">{detailQuery.data.name}</strong> —{' '}
              {detailQuery.data.description}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="label">Estado no catálogo</label>
                <Select
                  ariaLabel="Estado do módulo"
                  value={editStatus}
                  disabled={detailQuery.data.isCore}
                  onChange={(v) => setEditStatus(v as 'ACTIVE' | 'DEPRECATED' | 'DISABLED')}
                  options={[
                    { value: 'ACTIVE', label: 'Ativo' },
                    { value: 'DEPRECATED', label: 'Depreciado' },
                    { value: 'DISABLED', label: 'Desativado' },
                  ]}
                />
                {detailQuery.data.isCore ? (
                  <p className="mt-1 text-xs text-ink-muted">Módulo núcleo não pode ser desativado.</p>
                ) : null}
              </div>
              <div>
                <label className="label">Motivo da alteração (auditoria)</label>
                <input
                  type="text"
                  className="input"
                  placeholder="Ex.: Ajuste de compatibilidade ou janela de manutenção"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="label flex items-center gap-1.5">
                <GitFork size={14} />
                Dependências obrigatórias (validação anti-ciclo DAG)
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {allModules
                  .filter((m) => m.code !== detailQuery.data?.code)
                  .map((m) => (
                    <label
                      key={m.code}
                      className="flex cursor-pointer items-center gap-2 rounded border border-line/70 px-2.5 py-1.5 text-xs text-ink"
                    >
                      <input
                        type="checkbox"
                        checked={editDeps.includes(m.code)}
                        onChange={() => toggleDep(m.code)}
                      />
                      <span>{m.code}</span>
                    </label>
                  ))}
              </div>
            </div>

            <div>
              <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                <History size={14} />
                Histórico de alterações do módulo
              </h4>
              {(detailQuery.data.history ?? []).length === 0 ? (
                <p className="text-xs text-ink-muted">Nenhuma alteração registrada ainda.</p>
              ) : (
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {detailQuery.data.history?.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center justify-between rounded border border-line/70 px-2.5 py-1.5 text-xs"
                    >
                      <span>
                        <strong>{h.action}</strong> {h.reason ? `— ${h.reason}` : ''}
                      </span>
                      <span className="text-ink-muted">{formatDateTimeBr(h.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-line pt-4">
              <button type="button" className="btn-secondary" onClick={() => setSelectedCode(null)}>
                Cancelar
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={updateMut.isPending}
                onClick={() =>
                  updateMut.mutate({
                    code: detailQuery.data!.code,
                    status: editStatus,
                    dependencyCodes: editDeps,
                    reason: editReason,
                  })
                }
              >
                Salvar módulo
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
