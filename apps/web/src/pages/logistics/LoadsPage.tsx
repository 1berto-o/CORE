import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect } from '../../components/Select';

type LoadRow = {
  id: string;
  number: string;
  status: string;
  plannedWeightKg: string;
  freightContracted: string;
  carrier?: { name?: string } | null;
  vehicle?: { plate?: string } | null;
};
type Shipment = { id: string; number: string; status: string };
type Ref = { id: string; name?: string; code?: string; plate?: string };

export function LoadsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: {
      carrierId: '',
      vehicleId: '',
      driverId: '',
      shipmentId: '',
      weightKg: 10,
      volumeM3: 1,
      freightContracted: 0,
      originLabel: '',
      destLabel: '',
    },
  });
  const q = useQuery({
    queryKey: ['loads'],
    queryFn: () => api<{ data: LoadRow[] }>('/loads?pageSize=100'),
  });
  const carriers = useQuery({
    queryKey: ['carriers'],
    queryFn: () => api<{ data: Ref[] }>('/carriers?pageSize=100'),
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
  const shipments = useQuery({
    queryKey: ['shipments'],
    queryFn: () => api<{ data: Shipment[] } | Shipment[]>('/shipments?pageSize=100'),
    enabled: open,
  });
  const shipmentRows = useMemo(() => {
    const raw = shipments.data;
    if (!raw) return [] as Shipment[];
    return Array.isArray(raw) ? raw : raw.data || [];
  }, [shipments.data]);

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/loads', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['loads'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Logística"
        title="Cargas"
        description="Consolidação de expedições, capacidade e liberação."
        actions={
          hasPermission('loads.create') ? (
            <button className="btn-primary" type="button" onClick={() => { setError(null); setOpen(true); }}>
              Nova carga
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length ? <EmptyState title="Nenhuma carga" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Transportadora</th>
                <th>Veículo</th>
                <th>Peso</th>
                <th>Frete</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link className="text-accent hover:underline" to={`/loads/${r.id}`}>
                      {r.number}
                    </Link>
                  </td>
                  <td>{r.carrier?.name || '—'}</td>
                  <td>{r.vehicle?.plate || '—'}</td>
                  <td>{r.plannedWeightKg}</td>
                  <td>{r.freightContracted}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Nova carga" onClose={() => setOpen(false)} size="lg">
        <form
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => {
            setError(null);
            create.mutate({
              carrierId: v.carrierId || undefined,
              vehicleId: v.vehicleId || undefined,
              driverId: v.driverId || undefined,
              originLabel: v.originLabel || undefined,
              destLabel: v.destLabel || undefined,
              freightContracted: Number(v.freightContracted || 0),
              freightQuoted: Number(v.freightContracted || 0),
              shipments: v.shipmentId
                ? [{ shipmentId: v.shipmentId, weightKg: Number(v.weightKg), volumeM3: Number(v.volumeM3) }]
                : [],
              idempotencyKey: `ui-load-${Date.now()}`,
            });
          })}
        >
          <div>
            <label className="label" htmlFor="l-ship">
              Shipment
            </label>
            <FormSelect
              id="l-ship"
              control={form.control}
              name="shipmentId"
              rules={{ required: true }}
              ariaLabel="Shipment"
              loading={shipments.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...shipmentRows.map((s) => ({ value: s.id, label: `${s.number} (${s.status})` })),
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="l-car">
                Transportadora
              </label>
              <FormSelect
                id="l-car"
                control={form.control}
                name="carrierId"
                ariaLabel="Transportadora"
                loading={carriers.isLoading}
                options={[
                  { value: '', label: 'Opcional' },
                  ...(carriers.data?.data || []).map((c) => ({ value: c.id, label: String(c.code || c.name || c.id) })),
                ]}
              />
            </div>
            <div>
              <label className="label" htmlFor="l-veh">
                Veículo
              </label>
              <FormSelect
                id="l-veh"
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
              <label className="label" htmlFor="l-drv">
                Motorista
              </label>
              <FormSelect
                id="l-drv"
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
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="l-w">
                Peso (kg)
              </label>
              <input id="l-w" className="input" type="number" step="0.01" {...form.register('weightKg', { valueAsNumber: true })} />
            </div>
            <div>
              <label className="label" htmlFor="l-v">
                Volume (m³)
              </label>
              <input id="l-v" className="input" type="number" step="0.01" {...form.register('volumeM3', { valueAsNumber: true })} />
            </div>
            <div>
              <label className="label" htmlFor="l-f">
                Frete contratado
              </label>
              <input id="l-f" className="input" type="number" step="0.01" {...form.register('freightContracted', { valueAsNumber: true })} />
            </div>
          </div>
          <button className="btn-primary w-full" type="submit" disabled={create.isPending}>
            Criar carga
          </button>
        </form>
      </Modal>
    </div>
  );
}

type LoadDetail = {
  id: string;
  number: string;
  status: string;
  freightContracted: string;
  freightActual: string;
  carrier?: { name?: string } | null;
  vehicle?: { plate?: string } | null;
  driver?: { name?: string } | null;
  shipments?: Array<{ id: string; sequence: number; weightKg: string; volumeM3: string; shipment?: { number?: string; id: string; items?: Array<{ catalogItemId: string; itemCode: string; itemName: string; quantity: string }> } }>;
  events?: Array<{ id: string; occurredAt: string; eventType: string; description?: string | null }>;
  pods?: Array<{ id: string; status: string }>;
};

export function LoadDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const planForm = useForm({
    defaultValues: { carrierId: '', vehicleId: '', driverId: '', freightContracted: 0 },
  });

  const q = useQuery({
    queryKey: ['loads', id],
    queryFn: () => api<LoadDetail>(`/loads/${id}`),
    enabled: !!id,
  });
  const carriers = useQuery({
    queryKey: ['carriers'],
    queryFn: () => api<{ data: Ref[] }>('/carriers?pageSize=100'),
    enabled: planOpen,
  });
  const vehicles = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => api<{ data: Ref[] }>('/vehicles?pageSize=100'),
    enabled: planOpen,
  });
  const drivers = useQuery({
    queryKey: ['drivers'],
    queryFn: () => api<{ data: Ref[] }>('/drivers?pageSize=100'),
    enabled: planOpen,
  });

  const act = useMutation({
    mutationFn: (path: string) => api(path, { method: 'POST', body: {} }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['loads', id] });
      await qc.invalidateQueries({ queryKey: ['loads'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const plan = useMutation({
    mutationFn: (body: Record<string, unknown>) => api(`/loads/${id}/plan`, { method: 'POST', body }),
    onSuccess: async () => {
      setPlanOpen(false);
      await qc.invalidateQueries({ queryKey: ['loads', id] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const row = q.data;
  const can = (perm: string) => hasPermission(perm);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Logística"
        title={row ? `Carga ${row.number}` : 'Carga'}
        description="Shipments, eventos, planejamento e execução."
        actions={
          row ? (
            <div className="flex flex-wrap gap-2">
              {row.status === 'DRAFT' && can('loads.plan') ? (
                <button className="btn-secondary" type="button" onClick={() => setPlanOpen(true)}>
                  Planejar
                </button>
              ) : null}
              {row.status === 'PLANNED' && can('loads.release') ? (
                <button
                  className="btn-primary"
                  type="button"
                  onClick={() => {
                    if (confirm('Liberar esta carga?')) act.mutate(`/loads/${id}/release`);
                  }}
                >
                  Liberar
                </button>
              ) : null}
              {row.status === 'RELEASED' && can('loads.execute') ? (
                <button className="btn-primary" type="button" onClick={() => act.mutate(`/loads/${id}/start-transit`)}>
                  Iniciar trânsito
                </button>
              ) : null}
              {['IN_TRANSIT', 'PARTIALLY_DELIVERED'].includes(row.status) && can('loads.complete') ? (
                <button
                  className="btn-primary"
                  type="button"
                  onClick={() => {
                    if (confirm('Concluir carga? Requer POD registrado.')) act.mutate(`/loads/${id}/complete`);
                  }}
                >
                  Concluir
                </button>
              ) : null}
              {!['DELIVERED', 'CANCELLED'].includes(row.status) && can('loads.cancel') ? (
                <button
                  className="btn-danger"
                  type="button"
                  onClick={() => {
                    if (confirm('Cancelar carga?')) act.mutate(`/loads/${id}/cancel`);
                  }}
                >
                  Cancelar
                </button>
              ) : null}
            </div>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !row ? <EmptyState title="Carga não encontrada" /> : null}
      {row ? (
        <>
          <div className="card-panel grid gap-3 p-4 text-sm sm:grid-cols-4">
            <div>
              <div className="text-ink-muted">Status</div>
              <StatusBadge status={row.status} />
            </div>
            <div>
              <div className="text-ink-muted">Transportadora</div>
              <div>{row.carrier?.name || '—'}</div>
            </div>
            <div>
              <div className="text-ink-muted">Frete contratado</div>
              <div>{row.freightContracted}</div>
            </div>
            <div>
              <div className="text-ink-muted">Frete realizado</div>
              <div>{row.freightActual}</div>
            </div>
          </div>
          <h2 className="font-display text-lg font-semibold">Expedições</h2>
          {(row.shipments || []).length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Seq</th>
                    <th>Shipment</th>
                    <th>Peso</th>
                    <th>Volume</th>
                  </tr>
                </thead>
                <tbody>
                  {(row.shipments || []).map((s) => (
                    <tr key={s.id}>
                      <td>{s.sequence}</td>
                      <td>{s.shipment?.number || s.shipment?.id}</td>
                      <td>{s.weightKg}</td>
                      <td>{s.volumeM3}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="Sem shipments" />
          )}
          <h2 className="font-display text-lg font-semibold">Eventos</h2>
          {(row.events || []).length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Quando</th>
                    <th>Tipo</th>
                    <th>Descrição</th>
                  </tr>
                </thead>
                <tbody>
                  {(row.events || []).map((e) => (
                    <tr key={e.id}>
                      <td>{String(e.occurredAt).replace('T', ' ').slice(0, 19)}</td>
                      <td>{e.eventType}</td>
                      <td>{e.description || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="Sem eventos" />
          )}
        </>
      ) : null}

      <Modal open={planOpen} title="Planejar carga" onClose={() => setPlanOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={planForm.handleSubmit((v) => {
            setError(null);
            const body: Record<string, unknown> = {
              freightContracted: Number(v.freightContracted || row?.freightContracted || 0),
            };
            if (v.carrierId) body.carrierId = v.carrierId;
            if (v.vehicleId) body.vehicleId = v.vehicleId;
            if (v.driverId) body.driverId = v.driverId;
            plan.mutate(body);
          })}
        >
          <div>
            <label className="label" htmlFor="plan-carrier">
              Transportadora
            </label>
            <FormSelect
              id="plan-carrier"
              control={planForm.control}
              name="carrierId"
              ariaLabel="Transportadora"
              loading={carriers.isLoading}
              options={[
                { value: '', label: 'Manter atual' },
                ...(carriers.data?.data || []).map((c) => ({ value: c.id, label: String(c.code || c.name || c.id) })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="plan-vehicle">
              Veículo
            </label>
            <FormSelect
              id="plan-vehicle"
              control={planForm.control}
              name="vehicleId"
              ariaLabel="Veículo"
              loading={vehicles.isLoading}
              options={[
                { value: '', label: 'Manter atual' },
                ...(vehicles.data?.data || []).map((v) => ({ value: v.id, label: String(v.plate || v.code || v.id) })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="plan-driver">
              Motorista
            </label>
            <FormSelect
              id="plan-driver"
              control={planForm.control}
              name="driverId"
              ariaLabel="Motorista"
              loading={drivers.isLoading}
              options={[
                { value: '', label: 'Manter atual' },
                ...(drivers.data?.data || []).map((d) => ({ value: d.id, label: String(d.name || d.code || d.id) })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="plan-freight">
              Frete contratado
            </label>
            <input
              id="plan-freight"
              className="input"
              type="number"
              step="0.01"
              {...planForm.register('freightContracted', { valueAsNumber: true })}
            />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={plan.isPending}>
            Confirmar planejamento
          </button>
        </form>
      </Modal>
    </div>
  );
}
