import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect, Select } from '../../components/Select';

type EventRow = {
  id: string;
  occurredAt: string;
  eventType: string;
  locationLabel?: string | null;
  description?: string | null;
  loadId?: string | null;
};
type Occurrence = {
  id: string;
  number: string;
  category: string;
  title: string;
  status: string;
  description?: string | null;
  resolution?: string | null;
};
type PodRow = {
  id: string;
  number: string;
  status: string;
  receiverName?: string | null;
  shipmentId: string;
  shipment?: { number?: string } | null;
};
type ReverseRow = {
  id: string;
  number: string;
  reason: string;
  status: string;
  items?: Array<{ id: string }>;
};
type ReverseDetail = {
  id: string;
  number: string;
  reason: string;
  status: string;
  notes?: string | null;
  items: Array<{
    id: string;
    catalogItemId: string;
    itemCode: string;
    itemName: string;
    quantity: string;
    disposition?: string | null;
  }>;
};
type Ref = { id: string; number?: string; code?: string; name?: string };
type ShipmentDetail = {
  id: string;
  number: string;
  items: Array<{
    catalogItemId: string;
    itemCode: string;
    itemName: string;
    quantity: string;
  }>;
};

const EVENT_TYPES = [
  'COLLECTION',
  'DEPARTED',
  'ARRIVED_HUB',
  'DELIVERY_IN_PROGRESS',
  'DELIVERED',
  'PARTIAL_DELIVERY',
  'DELIVERY_FAILED',
  'DELAY',
  'DAMAGE',
  'LOSS',
  'RETURN',
  'CUSTOM',
] as const;

export function TrackingPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { eventType: 'CUSTOM', loadId: '', locationLabel: '', description: '' },
  });
  const q = useQuery({
    queryKey: ['logistics-events'],
    queryFn: () => api<{ data: EventRow[] }>('/logistics-events?pageSize=100'),
  });
  const loads = useQuery({
    queryKey: ['loads'],
    queryFn: () => api<{ data: Ref[] }>('/loads?pageSize=100'),
    enabled: open,
  });
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/logistics-events', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      form.reset({ eventType: 'CUSTOM', loadId: '', locationLabel: '', description: '' });
      await qc.invalidateQueries({ queryKey: ['logistics-events'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Logística"
        title="Rastreamento"
        description="Linha do tempo append-only. Eventos não podem ser editados ou excluídos."
        actions={
          hasPermission('logistics.events.record') ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Registrar evento
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length ? <EmptyState title="Nenhum evento" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Tipo</th>
                <th>Local</th>
                <th>Descrição</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{String(r.occurredAt).replace('T', ' ').slice(0, 19)}</td>
                  <td>{r.eventType}</td>
                  <td>{r.locationLabel || '—'}</td>
                  <td>{r.description || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <Modal open={open} title="Registrar evento" onClose={() => setOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => {
            setError(null);
            create.mutate({
              eventType: v.eventType,
              loadId: v.loadId || undefined,
              locationLabel: v.locationLabel || undefined,
              description: v.description || undefined,
            });
          })}
        >
          <div>
            <label className="label" htmlFor="ev-type">
              Tipo
            </label>
            <FormSelect
              id="ev-type"
              control={form.control}
              name="eventType"
              rules={{ required: true }}
              ariaLabel="Tipo"
              options={EVENT_TYPES.map((t) => ({ value: t, label: t }))}
            />
          </div>
          <div>
            <label className="label" htmlFor="ev-load">
              Carga
            </label>
            <FormSelect
              id="ev-load"
              control={form.control}
              name="loadId"
              ariaLabel="Carga"
              loading={loads.isLoading}
              options={[
                { value: '', label: 'Opcional' },
                ...(loads.data?.data || []).map((l) => ({ value: l.id, label: String(l.number || l.id) })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="ev-loc">
              Localização
            </label>
            <input id="ev-loc" className="input" {...form.register('locationLabel')} />
          </div>
          <div>
            <label className="label" htmlFor="ev-desc">
              Observações
            </label>
            <textarea id="ev-desc" className="input" rows={3} {...form.register('description')} />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={create.isPending}>
            Registrar
          </button>
        </form>
      </Modal>
    </div>
  );
}

export function OccurrencesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [resolveId, setResolveId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const form = useForm({ defaultValues: { loadId: '', category: 'DELAY', title: '', description: '' } });
  const resolveForm = useForm({ defaultValues: { resolution: '' } });
  const q = useQuery({
    queryKey: ['occurrences', statusFilter],
    queryFn: () =>
      api<{ data: Occurrence[] }>(`/occurrences?pageSize=100${statusFilter ? `&status=${statusFilter}` : ''}`),
  });
  const loads = useQuery({
    queryKey: ['loads'],
    queryFn: () => api<{ data: Ref[] }>('/loads?pageSize=100'),
    enabled: open,
  });
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/occurrences', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      form.reset({ loadId: '', category: 'DELAY', title: '', description: '' });
      await qc.invalidateQueries({ queryKey: ['occurrences'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const resolve = useMutation({
    mutationFn: ({ id, resolution }: { id: string; resolution: string }) =>
      api(`/occurrences/${id}/resolve`, { method: 'POST', body: { resolution } }),
    onSuccess: async () => {
      setResolveId(null);
      resolveForm.reset();
      await qc.invalidateQueries({ queryKey: ['occurrences'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const rows = q.data?.data || [];
  const canManage = hasPermission('occurrences.manage');

  return (
    <div>
      <PageHeader
        eyebrow="Logística"
        title="Ocorrências"
        description="Atrasos, avarias e resoluções auditáveis."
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
              Abrir ocorrência
            </button>
          ) : null
        }
      />
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="w-full max-w-xs">
          <Select
            ariaLabel="Filtrar status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: '', label: 'Todos os status' },
              { value: 'OPEN', label: 'OPEN' },
              { value: 'IN_PROGRESS', label: 'IN_PROGRESS' },
              { value: 'RESOLVED', label: 'RESOLVED' },
              { value: 'CLOSED', label: 'CLOSED' },
            ]}
          />
        </div>
      </div>
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length ? <EmptyState title="Nenhuma ocorrência" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Categoria</th>
                <th>Título</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.number}</td>
                  <td>{r.category}</td>
                  <td>{r.title}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td>
                    {canManage && !['RESOLVED', 'CLOSED'].includes(r.status) ? (
                      <button
                        className="btn-secondary"
                        type="button"
                        onClick={() => {
                          setError(null);
                          setResolveId(r.id);
                        }}
                      >
                        Resolver
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Abrir ocorrência" onClose={() => setOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => {
            setError(null);
            create.mutate({
              loadId: v.loadId || undefined,
              category: v.category,
              title: v.title,
              description: v.description || undefined,
            });
          })}
        >
          <div>
            <label className="label" htmlFor="oc-cat">
              Categoria
            </label>
            <FormSelect
              id="oc-cat"
              control={form.control}
              name="category"
              rules={{ required: true }}
              ariaLabel="Categoria"
              options={[
                { value: 'DELAY', label: 'DELAY' },
                { value: 'DAMAGE', label: 'DAMAGE' },
                { value: 'LOSS', label: 'LOSS' },
                { value: 'THEFT', label: 'THEFT' },
                { value: 'OTHER', label: 'OTHER' },
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="oc-title">
              Título
            </label>
            <input id="oc-title" className="input" {...form.register('title', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="oc-load">
              Carga
            </label>
            <FormSelect
              id="oc-load"
              control={form.control}
              name="loadId"
              ariaLabel="Carga"
              loading={loads.isLoading}
              options={[
                { value: '', label: 'Opcional' },
                ...(loads.data?.data || []).map((l) => ({ value: l.id, label: String(l.number || l.id) })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="oc-desc">
              Descrição
            </label>
            <textarea id="oc-desc" className="input" rows={3} {...form.register('description')} />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={create.isPending}>
            Abrir
          </button>
        </form>
      </Modal>

      <Modal open={!!resolveId} title="Resolver ocorrência" onClose={() => setResolveId(null)}>
        <form
          className="space-y-3"
          onSubmit={resolveForm.handleSubmit((v) => {
            if (!resolveId) return;
            setError(null);
            resolve.mutate({ id: resolveId, resolution: v.resolution });
          })}
        >
          <div>
            <label className="label" htmlFor="oc-res">
              Resolução
            </label>
            <textarea id="oc-res" className="input" rows={4} {...resolveForm.register('resolution', { required: true })} />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={resolve.isPending}>
            Confirmar resolução
          </button>
        </form>
      </Modal>
    </div>
  );
}

export function PodsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shipmentId, setShipmentId] = useState('');
  const form = useForm({
    defaultValues: { loadId: '', receiverName: '', receiverDoc: '', notes: '' },
  });
  const q = useQuery({
    queryKey: ['pods'],
    queryFn: () => api<{ data: PodRow[] }>('/proofs-of-delivery?pageSize=100'),
  });
  const shipments = useQuery({
    queryKey: ['shipments'],
    queryFn: () => api<{ data: Ref[] } | Ref[]>('/shipments?pageSize=100'),
    enabled: open,
  });
  const shipmentRows = useMemo(() => {
    const raw = shipments.data;
    if (!raw) return [] as Ref[];
    return Array.isArray(raw) ? raw : raw.data || [];
  }, [shipments.data]);
  const shipmentDetail = useQuery({
    queryKey: ['shipments', shipmentId],
    queryFn: () => api<ShipmentDetail>(`/shipments/${shipmentId}`),
    enabled: open && !!shipmentId,
  });
  const loads = useQuery({
    queryKey: ['loads'],
    queryFn: () => api<{ data: Ref[] }>('/loads?pageSize=100'),
    enabled: open,
  });
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/proofs-of-delivery', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      setShipmentId('');
      form.reset();
      await qc.invalidateQueries({ queryKey: ['pods'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Logística"
        title="Comprovantes de entrega"
        description="Registro de POD com quantidades entregues/recusadas."
        actions={
          hasPermission('deliveries.confirm') ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Registrar POD
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length ? <EmptyState title="Nenhum comprovante" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Shipment</th>
                <th>Recebedor</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.number}</td>
                  <td>{r.shipment?.number || r.shipmentId}</td>
                  <td>{r.receiverName || '—'}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Registrar comprovante" onClose={() => setOpen(false)} size="lg">
        <form
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => {
            setError(null);
            const items = (shipmentDetail.data?.items || []).map((it) => ({
              catalogItemId: it.catalogItemId,
              itemCode: it.itemCode,
              itemName: it.itemName,
              qtyShipped: Number(it.quantity),
              qtyDelivered: Number(it.quantity),
              qtyRefused: 0,
            }));
            if (!shipmentId || !items.length) {
              setError('Selecione um shipment com itens.');
              return;
            }
            create.mutate({
              shipmentId,
              loadId: v.loadId || undefined,
              receiverName: v.receiverName || undefined,
              receiverDoc: v.receiverDoc || undefined,
              notes: v.notes || undefined,
              items,
            });
          })}
        >
          <div>
            <label className="label" htmlFor="pod-ship">
              Shipment
            </label>
            <Select
              id="pod-ship"
              ariaLabel="Shipment"
              value={shipmentId}
              onChange={setShipmentId}
              loading={shipments.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...shipmentRows.map((s) => ({ value: s.id, label: String(s.number || s.id) })),
              ]}
            />
          </div>
          {shipmentDetail.data?.items?.length ? (
            <div className="rounded border border-line p-3 text-sm">
              <div className="mb-1 font-medium">Itens ({shipmentDetail.data.items.length})</div>
              <ul className="list-disc pl-5">
                {shipmentDetail.data.items.map((it) => (
                  <li key={it.catalogItemId}>
                    {it.itemCode} — {it.itemName} (qtd {it.quantity})
                  </li>
                ))}
              </ul>
            </div>
          ) : shipmentId ? (
            <p className="text-sm text-ink-muted">Carregando itens do shipment…</p>
          ) : null}
          <div>
            <label className="label" htmlFor="pod-load">
              Carga
            </label>
            <FormSelect
              id="pod-load"
              control={form.control}
              name="loadId"
              ariaLabel="Carga"
              loading={loads.isLoading}
              options={[
                { value: '', label: 'Opcional' },
                ...(loads.data?.data || []).map((l) => ({ value: l.id, label: String(l.number || l.id) })),
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="pod-recv">
                Recebedor
              </label>
              <input id="pod-recv" className="input" {...form.register('receiverName')} />
            </div>
            <div>
              <label className="label" htmlFor="pod-doc">
                Documento
              </label>
              <input id="pod-doc" className="input" {...form.register('receiverDoc')} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="pod-notes">
              Observações
            </label>
            <textarea id="pod-notes" className="input" rows={2} {...form.register('notes')} />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={create.isPending}>
            Confirmar POD
          </button>
        </form>
      </Modal>
    </div>
  );
}

export function ReverseLogisticsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: {
      reason: '',
      warehouseId: '',
      catalogItemId: '',
      quantity: 1,
      notes: '',
    },
  });
  const q = useQuery({
    queryKey: ['reverse-logistics'],
    queryFn: () => api<{ data: ReverseRow[] }>('/reverse-logistics?pageSize=100'),
  });
  const warehouses = useQuery({
    queryKey: ['warehouses'],
    queryFn: () => api<{ data: Ref[] }>('/warehouses?pageSize=100'),
    enabled: open,
  });
  const products = useQuery({
    queryKey: ['products'],
    queryFn: () => api<{ data: Array<Ref & { name: string }> }>('/products?pageSize=100'),
    enabled: open,
  });
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/reverse-logistics', { method: 'POST', body }),
    onSuccess: async () => {
      setOpen(false);
      form.reset({ reason: '', warehouseId: '', catalogItemId: '', quantity: 1, notes: '' });
      await qc.invalidateQueries({ queryKey: ['reverse-logistics'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Logística"
        title="Logística reversa"
        description="Solicitação, aprovação, recebimento, inspeção e destinação via StockLedger."
        actions={
          hasPermission('reverse_logistics.manage') ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Nova solicitação
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length ? <EmptyState title="Nenhuma solicitação" /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Motivo</th>
                <th>Itens</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link className="text-accent hover:underline" to={`/reverse-logistics/${r.id}`}>
                      {r.number}
                    </Link>
                  </td>
                  <td>{r.reason}</td>
                  <td>{r.items?.length ?? 0}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Solicitar logística reversa" onClose={() => setOpen(false)} size="lg">
        <form
          className="space-y-3"
          onSubmit={form.handleSubmit((v) => {
            setError(null);
            const product = (products.data?.data || []).find((p) => p.id === v.catalogItemId);
            if (!product) {
              setError('Selecione um produto.');
              return;
            }
            create.mutate({
              reason: v.reason,
              warehouseId: v.warehouseId || undefined,
              notes: v.notes || undefined,
              items: [
                {
                  catalogItemId: product.id,
                  itemCode: product.code || product.id,
                  itemName: product.name,
                  quantity: Number(v.quantity),
                },
              ],
              idempotencyKey: `ui-rev-${Date.now()}`,
            });
          })}
        >
          <div>
            <label className="label" htmlFor="rv-reason">
              Motivo
            </label>
            <input id="rv-reason" className="input" {...form.register('reason', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="rv-wh">
              Depósito
            </label>
            <FormSelect
              id="rv-wh"
              control={form.control}
              name="warehouseId"
              ariaLabel="Depósito"
              loading={warehouses.isLoading}
              options={[
                { value: '', label: 'Opcional' },
                ...(warehouses.data?.data || []).map((w) => ({ value: w.id, label: String(w.code || w.name || w.id) })),
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="rv-item">
                Produto
              </label>
              <FormSelect
                id="rv-item"
                control={form.control}
                name="catalogItemId"
                rules={{ required: true }}
                ariaLabel="Produto"
                loading={products.isLoading}
                options={[
                  { value: '', label: 'Selecione' },
                  ...(products.data?.data || []).map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
                ]}
              />
            </div>
            <div>
              <label className="label" htmlFor="rv-qty">
                Quantidade
              </label>
              <input id="rv-qty" className="input" type="number" step="0.0001" min="0.0001" {...form.register('quantity', { valueAsNumber: true })} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="rv-notes">
              Observações
            </label>
            <textarea id="rv-notes" className="input" rows={2} {...form.register('notes')} />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={create.isPending}>
            Criar solicitação
          </button>
        </form>
      </Modal>
    </div>
  );
}

export function ReverseLogisticsDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [inspectOpen, setInspectOpen] = useState(false);
  const [dispositions, setDispositions] = useState<Record<string, 'REINTEGRATE' | 'QUARANTINE' | 'SCRAP'>>({});

  const q = useQuery({
    queryKey: ['reverse-logistics', id],
    queryFn: () => api<ReverseDetail>(`/reverse-logistics/${id}`),
    enabled: !!id,
  });

  useEffect(() => {
    if (!q.data?.items) return;
    const next: Record<string, 'REINTEGRATE' | 'QUARANTINE' | 'SCRAP'> = {};
    for (const it of q.data.items) {
      next[it.id] = (it.disposition as 'REINTEGRATE' | 'QUARANTINE' | 'SCRAP') || 'REINTEGRATE';
    }
    setDispositions(next);
  }, [q.data]);

  const act = useMutation({
    mutationFn: (path: string) => api(path, { method: 'POST', body: {} }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['reverse-logistics', id] });
      await qc.invalidateQueries({ queryKey: ['reverse-logistics'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const inspect = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api(`/reverse-logistics/${id}/inspect-close`, { method: 'POST', body }),
    onSuccess: async () => {
      setInspectOpen(false);
      await qc.invalidateQueries({ queryKey: ['reverse-logistics', id] });
      await qc.invalidateQueries({ queryKey: ['reverse-logistics'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const row = q.data;
  const canManage = hasPermission('reverse_logistics.manage');
  const canApprove = hasPermission('reverse_logistics.approve');

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Logística"
        title={row ? `Reversa ${row.number}` : 'Logística reversa'}
        description="Ciclo operacional completo até destinação de estoque."
        actions={
          row ? (
            <div className="flex flex-wrap gap-2">
              {row.status === 'DRAFT' && canManage ? (
                <button className="btn-secondary" type="button" onClick={() => act.mutate(`/reverse-logistics/${id}/submit`)}>
                  Submeter
                </button>
              ) : null}
              {row.status === 'SUBMITTED' && canApprove ? (
                <button className="btn-primary" type="button" onClick={() => act.mutate(`/reverse-logistics/${id}/approve`)}>
                  Aprovar
                </button>
              ) : null}
              {(row.status === 'APPROVED' || row.status === 'COLLECTING') && canManage ? (
                <button className="btn-primary" type="button" onClick={() => act.mutate(`/reverse-logistics/${id}/receive`)}>
                  {row.status === 'APPROVED' ? 'Iniciar coleta' : 'Registrar recebimento'}
                </button>
              ) : null}
              {row.status === 'RECEIVED' && canManage ? (
                <button className="btn-primary" type="button" onClick={() => setInspectOpen(true)}>
                  Inspecionar e encerrar
                </button>
              ) : null}
            </div>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !row ? <EmptyState title="Solicitação não encontrada" /> : null}
      {row ? (
        <>
          <div className="card-panel grid gap-3 p-4 text-sm sm:grid-cols-3">
            <div>
              <div className="text-ink-muted">Status</div>
              <StatusBadge status={row.status} />
            </div>
            <div>
              <div className="text-ink-muted">Motivo</div>
              <div>{row.reason}</div>
            </div>
            <div>
              <div className="text-ink-muted">Observações</div>
              <div>{row.notes || '—'}</div>
            </div>
          </div>
          <h2 className="font-display text-lg font-semibold">Itens</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Item</th>
                  <th>Qtd</th>
                  <th>Destinação</th>
                </tr>
              </thead>
              <tbody>
                {row.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.itemCode}</td>
                    <td>{it.itemName}</td>
                    <td>{it.quantity}</td>
                    <td>{it.disposition || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-ink-muted">
            Destinações REINTEGRATE, QUARANTINE e SCRAP geram movimentos no StockLedger. Saldos não são alterados diretamente pela interface.
          </p>
        </>
      ) : null}

      <Modal open={inspectOpen} title="Inspeção e destinação" onClose={() => setInspectOpen(false)} size="lg">
        <div className="space-y-3">
          {(row?.items || []).map((it) => (
            <div key={it.id} className="grid gap-2 rounded border border-line p-3 sm:grid-cols-[1fr_auto]">
              <div className="text-sm">
                <div className="font-medium">
                  {it.itemCode} — {it.itemName}
                </div>
                <div className="text-ink-muted">Qtd {it.quantity}</div>
              </div>
              <div className="min-w-[11rem]">
                <Select
                  ariaLabel={`Destinação ${it.itemCode}`}
                  value={dispositions[it.id] || 'REINTEGRATE'}
                  onChange={(v) =>
                    setDispositions((prev) => ({
                      ...prev,
                      [it.id]: v as 'REINTEGRATE' | 'QUARANTINE' | 'SCRAP',
                    }))
                  }
                  options={[
                    { value: 'REINTEGRATE', label: 'REINTEGRATE' },
                    { value: 'QUARANTINE', label: 'QUARANTINE' },
                    { value: 'SCRAP', label: 'SCRAP' },
                  ]}
                />
              </div>
            </div>
          ))}
          <button
            className="btn-primary w-full"
            type="button"
            disabled={inspect.isPending}
            onClick={() => {
              setError(null);
              inspect.mutate({
                items: (row?.items || []).map((it) => ({
                  itemId: it.id,
                  disposition: dispositions[it.id] || 'REINTEGRATE',
                  qtyReceived: Number(it.quantity),
                })),
              });
            }}
          >
            Encerrar com destinações
          </button>
        </div>
      </Modal>
    </div>
  );
}
