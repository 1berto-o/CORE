import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';

type Carrier = {
  id: string;
  code: string;
  name: string;
  ownership: string;
  status: string;
  leadTimeDays: number;
  services?: Array<{ id: string; code: string; name: string }>;
  regions?: Array<{ id: string; code: string; name: string; stateCodes?: string[] }>;
};

export function CarrierDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [svcOpen, setSvcOpen] = useState(false);
  const [regOpen, setRegOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const svcForm = useForm<{ code: string; name: string; description?: string }>();
  const regForm = useForm<{ code: string; name: string; stateCodes?: string }>();

  const q = useQuery({
    queryKey: ['carriers', id],
    queryFn: () => api<Carrier>(`/carriers/${id}`),
    enabled: !!id,
  });
  const addService = useMutation({
    mutationFn: (body: { code: string; name: string; description?: string }) =>
      api(`/carriers/${id}/services`, { method: 'POST', body }),
    onSuccess: async () => {
      setSvcOpen(false);
      svcForm.reset();
      await qc.invalidateQueries({ queryKey: ['carriers', id] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const addRegion = useMutation({
    mutationFn: (body: { code: string; name: string; stateCodes?: string[] }) =>
      api(`/carriers/${id}/regions`, { method: 'POST', body }),
    onSuccess: async () => {
      setRegOpen(false);
      regForm.reset();
      await qc.invalidateQueries({ queryKey: ['carriers', id] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const row = q.data;
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Logística"
        title={row ? `${row.code} — ${row.name}` : 'Transportadora'}
        description="Serviços, regiões e situação cadastral."
        actions={
          row ? (
            <StatusBadge status={row.status} />
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !row ? <EmptyState title="Transportadora não encontrada" /> : null}
      {row ? (
        <>
          <div className="card-panel grid gap-3 p-4 text-sm sm:grid-cols-3">
            <div>
              <div className="text-ink-muted">Tipo</div>
              <div>{row.ownership}</div>
            </div>
            <div>
              <div className="text-ink-muted">Lead time</div>
              <div>{row.leadTimeDays} dias</div>
            </div>
            <div>
              <div className="text-ink-muted">Código</div>
              <div className="font-mono text-xs">{row.code}</div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold">Serviços</h2>
            {hasPermission('carriers.manage') ? (
              <button className="btn-secondary" type="button" onClick={() => { setError(null); setSvcOpen(true); }}>
                Adicionar serviço
              </button>
            ) : null}
          </div>
          {(row.services || []).length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Nome</th>
                  </tr>
                </thead>
                <tbody>
                  {(row.services || []).map((s) => (
                    <tr key={s.id}>
                      <td className="font-mono text-xs">{s.code}</td>
                      <td>{s.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="Nenhum serviço" />
          )}

          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold">Regiões</h2>
            {hasPermission('carriers.manage') ? (
              <button className="btn-secondary" type="button" onClick={() => { setError(null); setRegOpen(true); }}>
                Adicionar região
              </button>
            ) : null}
          </div>
          {(row.regions || []).length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Nome</th>
                    <th>UFs</th>
                  </tr>
                </thead>
                <tbody>
                  {(row.regions || []).map((r) => (
                    <tr key={r.id}>
                      <td className="font-mono text-xs">{r.code}</td>
                      <td>{r.name}</td>
                      <td>{(r.stateCodes || []).join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="Nenhuma região" />
          )}
        </>
      ) : null}

      <Modal open={svcOpen} title="Novo serviço" onClose={() => setSvcOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={svcForm.handleSubmit((v) => {
            setError(null);
            addService.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="svc-code">
              Código
            </label>
            <input id="svc-code" className="input" {...svcForm.register('code', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="svc-name">
              Nome
            </label>
            <input id="svc-name" className="input" {...svcForm.register('name', { required: true })} />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={addService.isPending}>
            Salvar
          </button>
        </form>
      </Modal>

      <Modal open={regOpen} title="Nova região" onClose={() => setRegOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={regForm.handleSubmit((v) => {
            setError(null);
            addRegion.mutate({
              code: v.code,
              name: v.name,
              stateCodes: v.stateCodes
                ? v.stateCodes
                    .split(',')
                    .map((s) => s.trim().toUpperCase())
                    .filter(Boolean)
                : [],
            });
          })}
        >
          <div>
            <label className="label" htmlFor="reg-code">
              Código
            </label>
            <input id="reg-code" className="input" {...regForm.register('code', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="reg-name">
              Nome
            </label>
            <input id="reg-name" className="input" {...regForm.register('name', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="reg-ufs">
              UFs (separadas por vírgula)
            </label>
            <input id="reg-ufs" className="input" placeholder="SP, RJ" {...regForm.register('stateCodes')} />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={addRegion.isPending}>
            Salvar
          </button>
        </form>
      </Modal>
    </div>
  );
}
