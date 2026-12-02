import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect } from '../../components/Select';

type RouteRow = {
  id: string;
  code: string;
  name: string;
  originLabel: string;
  destLabel: string;
  estimatedKm?: string | null;
  stops?: Array<{ id: string }>;
};
type TripRow = {
  id: string;
  number: string;
  status: string;
  vehicle?: { plate?: string } | null;
  driver?: { name?: string } | null;
  load?: { number?: string } | null;
  route?: { name?: string } | null;
};
type Ref = { id: string; name?: string; code?: string; plate?: string; number?: string };

export function RoutesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: {
      code: '',
      name: '',
      originLabel: '',
      destLabel: '',
      estimatedKm: 0,
      stopLabel: '',
    },
  });
  const q = useQuery({
    queryKey: ['logistics-routes'],
    queryFn: () => api<{ data: RouteRow[] }>('/logistics-routes?pageSize=100'),
  });
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/logistics-routes', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      form.reset();
      await qc.invalidateQueries({ queryKey: ['logistics-routes'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Logística"
        title="Rotas"
        description="Origem, destino e paradas sequenciadas."
        actions={
          hasPermission('routes.manage') ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Nova rota
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length ? <EmptyState title="Nenhuma rota" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nome</th>
                <th>Origem</th>
                <th>Destino</th>
                <th>Km</th>
                <th>Paradas</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td>{r.originLabel}</td>
                  <td>{r.destLabel}</td>
                  <td>{r.estimatedKm || '—'}</td>
                  <td>{r.stops?.length ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <Modal open={open} title="Nova rota" onClose={() => setOpen(false)} size="lg">
        <form
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => {
            setError(null);
            const stops = v.stopLabel
              ? [
                  { sequence: 1, label: v.originLabel || 'Origem' },
                  { sequence: 2, label: v.stopLabel },
                  { sequence: 3, label: v.destLabel || 'Destino' },
                ]
              : [
                  { sequence: 1, label: v.originLabel || 'Origem' },
                  { sequence: 2, label: v.destLabel || 'Destino' },
                ];
            create.mutate({
              code: v.code,
              name: v.name,
              originLabel: v.originLabel,
              destLabel: v.destLabel,
              estimatedKm: Number(v.estimatedKm || 0) || undefined,
              stops,
            });
          })}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="r-code">
                Código
              </label>
              <input id="r-code" className="input" {...form.register('code', { required: true })} />
            </div>
            <div>
              <label className="label" htmlFor="r-name">
                Nome
              </label>
              <input id="r-name" className="input" {...form.register('name', { required: true })} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="r-origin">
                Origem
              </label>
              <input id="r-origin" className="input" {...form.register('originLabel', { required: true })} />
            </div>
            <div>
              <label className="label" htmlFor="r-dest">
                Destino
              </label>
              <input id="r-dest" className="input" {...form.register('destLabel', { required: true })} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="r-km">
                Distância (km)
              </label>
              <input id="r-km" className="input" type="number" step="0.1" {...form.register('estimatedKm', { valueAsNumber: true })} />
            </div>
            <div>
              <label className="label" htmlFor="r-stop">
                Parada intermediária
              </label>
              <input id="r-stop" className="input" placeholder="Opcional" {...form.register('stopLabel')} />
            </div>
          </div>
          <button className="btn-primary w-full" type="submit" disabled={create.isPending}>
            Criar rota
          </button>
        </form>
      </Modal>
    </div>
  );
}

export function TripsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({ defaultValues: { loadId: '', routeId: '', vehicleId: '', driverId: '', distanceKm: 0 } });
  const q = useQuery({
    queryKey: ['trips'],
    queryFn: () => api<{ data: TripRow[] }>('/trips?pageSize=100'),
  });
  const loads = useQuery({
    queryKey: ['loads'],
    queryFn: () => api<{ data: Ref[] }>('/loads?pageSize=100'),
    enabled: open,
  });
  const routes = useQuery({
    queryKey: ['logistics-routes'],
    queryFn: () => api<{ data: Ref[] }>('/logistics-routes?pageSize=100'),
    enabled: open,
  });
  const vehicles = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => api<{ data: Ref[] }>('/vehicles?pageSize=100'),
    enabled: open,
  });
  const drivers = useQuery({
    queryKey: ['drivers'],
    queryFn: () => api<{ data: Ref[] }>('/drivers?pageSize=100'),
    enabled: open,
  });
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/trips', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      form.reset();
      await qc.invalidateQueries({ queryKey: ['trips'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const act = useMutation({
    mutationFn: (path: string) => api(path, { method: 'POST', body: {} }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['trips'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const rows = q.data?.data || [];
  const canManage = hasPermission('trips.manage');

  return (
    <div>
      <PageHeader
        eyebrow="Logística"
        title="Viagens"
        description="Associação de carga, veículo e motorista com execução."
        actions={
          canManage ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Nova viagem
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length ? <EmptyState title="Nenhuma viagem" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Carga</th>
                <th>Rota</th>
                <th>Veículo</th>
                <th>Motorista</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.number}</td>
                  <td>{r.load?.number || '—'}</td>
                  <td>{r.route?.name || '—'}</td>
                  <td>{r.vehicle?.plate || '—'}</td>
                  <td>{r.driver?.name || '—'}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {canManage && r.status === 'PLANNED' ? (
                        <button className="btn-secondary" type="button" onClick={() => act.mutate(`/trips/${r.id}/start`)}>
                          Iniciar
                        </button>
                      ) : null}
                      {canManage && r.status === 'IN_PROGRESS' ? (
                        <button
                          className="btn-primary"
                          type="button"
                          onClick={() => {
                            if (confirm('Concluir viagem?')) act.mutate(`/trips/${r.id}/complete`);
                          }}
                        >
                          Concluir
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <Modal open={open} title="Nova viagem" onClose={() => setOpen(false)} size="lg">
        <form
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => {
            setError(null);
            create.mutate({
              loadId: v.loadId || undefined,
              routeId: v.routeId || undefined,
              vehicleId: v.vehicleId || undefined,
              driverId: v.driverId || undefined,
              distanceKm: Number(v.distanceKm || 0) || undefined,
            });
          })}
        >
          <div>
            <label className="label" htmlFor="t-load">
              Carga
            </label>
            <FormSelect
              id="t-load"
              control={form.control}
              name="loadId"
              ariaLabel="Carga"
              loading={loads.isLoading}
              options={[
                { value: '', label: 'Opcional' },
                ...(loads.data?.data || []).map((l) => ({ value: l.id, label: String(l.number || l.code || l.id) })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="t-route">
              Rota
            </label>
            <FormSelect
              id="t-route"
              control={form.control}
              name="routeId"
              ariaLabel="Rota"
              loading={routes.isLoading}
              options={[
                { value: '', label: 'Opcional' },
                ...(routes.data?.data || []).map((r) => ({ value: r.id, label: String(r.code || r.name || r.id) })),
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="t-veh">
                Veículo
              </label>
              <FormSelect
                id="t-veh"
                control={form.control}
                name="vehicleId"
                ariaLabel="Veículo"
                loading={vehicles.isLoading}
                options={[
                  { value: '', label: 'Opcional' },
                  ...(vehicles.data?.data || []).map((v) => ({ value: v.id, label: String(v.plate || v.code || v.id) })),
                ]}
              />
            </div>
            <div>
              <label className="label" htmlFor="t-drv">
                Motorista
              </label>
              <FormSelect
                id="t-drv"
                control={form.control}
                name="driverId"
                ariaLabel="Motorista"
                loading={drivers.isLoading}
                options={[
                  { value: '', label: 'Opcional' },
                  ...(drivers.data?.data || []).map((d) => ({ value: d.id, label: String(d.name || d.code || d.id) })),
                ]}
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="t-km">
              Distância (km)
            </label>
            <input id="t-km" className="input" type="number" step="0.1" {...form.register('distanceKm', { valueAsNumber: true })} />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={create.isPending}>
            Criar viagem
          </button>
        </form>
      </Modal>
    </div>
  );
}
