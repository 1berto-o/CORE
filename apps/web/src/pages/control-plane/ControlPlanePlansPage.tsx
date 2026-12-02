import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Plus } from 'lucide-react';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { Select } from '../../components/Select';
import { ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { formatStatusBadge, PlatformModuleItem, PlatformPlanItem } from './control-plane-types';

export function ControlPlanePlansPage() {
  const qc = useQueryClient();
  const [openCreate, setOpenCreate] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [deploymentMode, setDeploymentMode] = useState<'SAAS' | 'ENTERPRISE_DEDICATED'>('SAAS');
  const [maxUsers, setMaxUsers] = useState('50');
  const [maxCompanies, setMaxCompanies] = useState('5');
  const [maxBranches, setMaxBranches] = useState('15');
  const [selectedModules, setSelectedModules] = useState<string[]>([
    'CORE_ADMIN',
    'COMMERCIAL',
    'INVENTORY',
    'FINANCE',
  ]);
  const [feedback, setFeedback] = useState<string | null>(null);

  const plansQuery = useQuery({
    queryKey: ['cp-plans'],
    queryFn: () => api<PlatformPlanItem[]>('/control-plane/plans'),
  });
  const modulesQuery = useQuery({
    queryKey: ['cp-modules'],
    queryFn: () => api<PlatformModuleItem[]>('/control-plane/modules'),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api('/control-plane/plans', {
        method: 'POST',
        body: {
          code: code.trim().toUpperCase(),
          name: name.trim(),
          description: description.trim(),
          deploymentMode,
          limits: {
            maxUsers: Number(maxUsers) || 10,
            maxCompanies: Number(maxCompanies) || 1,
            maxBranches: Number(maxBranches) || 2,
          },
          moduleCodes: selectedModules,
        },
      }),
    onSuccess: () => {
      setFeedback(`Plano ${code.toUpperCase()} criado com integridade validada.`);
      setOpenCreate(false);
      setCode('');
      setName('');
      setDescription('');
      qc.invalidateQueries({ queryKey: ['cp-plans'] });
      qc.invalidateQueries({ queryKey: ['cp-overview'] });
    },
  });

  function toggleModule(modCode: string) {
    if (modCode === 'CORE_ADMIN') return;
    setSelectedModules((prev) =>
      prev.includes(modCode) ? prev.filter((c) => c !== modCode) : [...prev, modCode],
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Oferta Comercial & Pacotes"
        title="Planos e Pacotes de Módulos"
        description="Empacotamento de módulos do CORE com validação automática de dependências obrigatórias e limites contratáveis."
        actions={
          <button type="button" className="btn-primary" onClick={() => setOpenCreate(true)}>
            <Plus size={15} />
            Novo plano
          </button>
        }
      />

      {feedback ? (
        <div className="flex items-center gap-2 rounded-lg border border-success/35 bg-success/10 px-4 py-2.5 text-sm text-success">
          <CheckCircle2 size={16} />
          <span>{feedback}</span>
        </div>
      ) : null}
      {plansQuery.error ? <ErrorBanner message={queryErrorMessage(plansQuery.error)} /> : null}
      {createMut.error ? <ErrorBanner message={queryErrorMessage(createMut.error)} /> : null}

      {plansQuery.isLoading ? (
        <LoadingBlock label="Carregando planos e pacotes..." />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {(plansQuery.data ?? []).map((plan) => {
            const badge = formatStatusBadge(plan.status);
            const limits = plan.limitsJson ?? {};
            return (
              <div key={plan.id} className="card-panel flex flex-col justify-between p-5">
                <div>
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                        {plan.code} • {plan.deploymentMode}
                      </span>
                      <h3 className="text-lg font-semibold text-ink">{plan.name}</h3>
                    </div>
                    <span className={badge.cls}>{badge.label}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-muted">{plan.description}</p>

                  <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg border border-line/70 bg-canvas-subtle p-2.5 text-center text-xs">
                    <div>
                      <div className="text-ink-muted">Usuários</div>
                      <div className="font-semibold text-ink">{limits.maxUsers ?? '∞'}</div>
                    </div>
                    <div>
                      <div className="text-ink-muted">Empresas</div>
                      <div className="font-semibold text-ink">{limits.maxCompanies ?? '∞'}</div>
                    </div>
                    <div>
                      <div className="text-ink-muted">Filiais</div>
                      <div className="font-semibold text-ink">{limits.maxBranches ?? '∞'}</div>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="mb-1.5 text-xs font-medium text-ink-muted">
                      Módulos incluídos ({plan.moduleCodes.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {plan.moduleCodes.map((m) => (
                        <span key={m} className="badge-neutral">
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-4 border-t border-line/70 pt-3 text-xs text-ink-muted">
                  Trial padrão: {plan.trialDays} dias • Assinaturas: {plan._count?.subscriptions ?? 0}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={openCreate} title="Criar Plano / Pacote" size="lg" onClose={() => setOpenCreate(false)}>
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Código do plano</label>
              <input
                type="text"
                className="input"
                placeholder="EX.: CORE_CUSTOM"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Modo de implantação</label>
              <Select
                ariaLabel="Modo do plano"
                value={deploymentMode}
                onChange={(v) => setDeploymentMode(v as 'SAAS' | 'ENTERPRISE_DEDICATED')}
                options={[
                  { value: 'SAAS', label: 'SaaS Multi-tenant' },
                  { value: 'ENTERPRISE_DEDICATED', label: 'Enterprise Dedicated' },
                ]}
              />
            </div>
          </div>

          <div>
            <label className="label">Nome</label>
            <input
              type="text"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Descrição</label>
            <input
              type="text"
              className="input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="label">Max Usuários</label>
              <input type="number" className="input" value={maxUsers} onChange={(e) => setMaxUsers(e.target.value)} />
            </div>
            <div>
              <label className="label">Max Empresas</label>
              <input type="number" className="input" value={maxCompanies} onChange={(e) => setMaxCompanies(e.target.value)} />
            </div>
            <div>
              <label className="label">Max Filiais</label>
              <input type="number" className="input" value={maxBranches} onChange={(e) => setMaxBranches(e.target.value)} />
            </div>
          </div>

          <div>
            <label className="label">Módulos incluídos</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(modulesQuery.data ?? []).map((m) => (
                <label
                  key={m.code}
                  className="flex cursor-pointer items-center gap-2 rounded border border-line/70 px-2.5 py-1.5 text-xs text-ink"
                >
                  <input
                    type="checkbox"
                    checked={selectedModules.includes(m.code)}
                    disabled={m.isCore}
                    onChange={() => toggleModule(m.code)}
                  />
                  <span>{m.code}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" className="btn-secondary" onClick={() => setOpenCreate(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={createMut.isPending || !code.trim() || !name.trim() || !description.trim()}
              onClick={() => createMut.mutate()}
            >
              Criar plano
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
