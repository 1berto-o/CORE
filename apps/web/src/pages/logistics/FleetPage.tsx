import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';

type Vehicle = {
  id: string;
  code: string;
  plate: string;
  category: string;
  maxWeightKg: string;
  maxVolumeM3: string;
  status: string;
};
type Driver = {
  id: string;
  code: string;
  name: string;
  licenseNumber?: string | null;
  licenseExpiresAt?: string | null;
  status: string;
};

export function FleetPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [vehOpen, setVehOpen] = useState(false);
  const [drvOpen, setDrvOpen] = useState(false);
  const [unavailId, setUnavailId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const vehForm = useForm<{
    code: string;
    plate: string;
    category: string;
    maxWeightKg?: number;
    maxVolumeM3?: number;
  }>();
  const drvForm = useForm<{
    code: string;
    name: string;
    licenseNumber?: string;
    licenseCategory?: string;
    licenseExpiresAt?: string;
    phone?: string;
  }>();
  const unavailForm = useForm<{ reason: string; startsAt: string; endsAt: string; notes?: string }>();

  const vehicles = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => api<{ data: Vehicle[] }>('/vehicles?pageSize=100'),
  });
  const drivers = useQuery({
    queryKey: ['drivers'],
    queryFn: () => api<{ data: Driver[] }>('/drivers?pageSize=100'),
  });

  const createVehicle = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/vehicles', { method: 'POST', body }),
    onSuccess: async () => {
      setVehOpen(false);
      vehForm.reset();
      await qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const createDriver = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/drivers', { method: 'POST', body }),
    onSuccess: async () => {
      setDrvOpen(false);
      drvForm.reset();
      await qc.invalidateQueries({ queryKey: ['drivers'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const addUnavail = useMutation({
    mutationFn: (body: { reason: string; startsAt: string; endsAt: string; notes?: string }) =>
      api(`/vehicles/${unavailId}/unavailability`, { method: 'POST', body }),
    onSuccess: async () => {
      setUnavailId(null);
      unavailForm.reset();
      await qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Logística"
        title="Frota e motoristas"
        description="Capacidade, disponibilidade e documentos."
      />
      <ErrorBanner
        message={
          vehicles.isError || drivers.isError
            ? queryErrorMessage(vehicles.error || drivers.error)
            : error
        }
      />

      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-ink">Veículos</h2>
        {hasPermission('fleet.manage') ? (
          <button className="btn-primary" type="button" onClick={() => { setError(null); setVehOpen(true); }}>
            Novo veículo
          </button>
        ) : null}
      </div>
      {vehicles.isLoading ? <LoadingBlock /> : null}
      {!vehicles.isLoading && !(vehicles.data?.data || []).length ? <EmptyState title="Nenhum veículo" /> : null}
      {(vehicles.data?.data || []).length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Placa</th>
                <th>Categoria</th>
                <th>Peso máx.</th>
                <th>Volume máx.</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(vehicles.data?.data || []).map((r) => (
                <tr key={r.id}>
                  <td>{r.code}</td>
                  <td className="font-mono text-xs">{r.plate}</td>
                  <td>{r.category}</td>
                  <td>{r.maxWeightKg}</td>
                  <td>{r.maxVolumeM3}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="text-right">
                    {hasPermission('fleet.manage') ? (
                      <button
                        className="btn-ghost text-xs"
                        type="button"
                        onClick={() => {
                          setError(null);
                          setUnavailId(r.id);
                        }}
                      >
                        Indisponibilidade
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-ink">Motoristas</h2>
        {hasPermission('drivers.manage') ? (
          <button className="btn-primary" type="button" onClick={() => { setError(null); setDrvOpen(true); }}>
            Novo motorista
          </button>
        ) : null}
      </div>
      {drivers.isLoading ? <LoadingBlock /> : null}
      {!drivers.isLoading && !(drivers.data?.data || []).length ? <EmptyState title="Nenhum motorista" /> : null}
      {(drivers.data?.data || []).length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nome</th>
                <th>CNH</th>
                <th>Validade</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(drivers.data?.data || []).map((r) => (
                <tr key={r.id}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td>{r.licenseNumber || '—'}</td>
                  <td>{r.licenseExpiresAt ? String(r.licenseExpiresAt).slice(0, 10) : '—'}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={vehOpen} title="Novo veículo" onClose={() => setVehOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={vehForm.handleSubmit((v) => {
            setError(null);
            createVehicle.mutate({
              ...v,
              plate: v.plate.toUpperCase(),
              maxWeightKg: Number(v.maxWeightKg || 0),
              maxVolumeM3: Number(v.maxVolumeM3 || 0),
            });
          })}
        >
          <div>
            <label className="label" htmlFor="v-code">
              Código
            </label>
            <input id="v-code" className="input" {...vehForm.register('code', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="v-plate">
              Placa
            </label>
            <input id="v-plate" className="input" {...vehForm.register('plate', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="v-cat">
              Categoria
            </label>
            <input id="v-cat" className="input" {...vehForm.register('category', { required: true })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="v-w">
                Peso máx. (kg)
              </label>
              <input id="v-w" className="input" type="number" step="0.01" {...vehForm.register('maxWeightKg', { valueAsNumber: true })} />
            </div>
            <div>
              <label className="label" htmlFor="v-vol">
                Volume máx. (m³)
              </label>
              <input id="v-vol" className="input" type="number" step="0.01" {...vehForm.register('maxVolumeM3', { valueAsNumber: true })} />
            </div>
          </div>
          <button className="btn-primary w-full" type="submit" disabled={createVehicle.isPending}>
            Salvar
          </button>
        </form>
      </Modal>

      <Modal open={drvOpen} title="Novo motorista" onClose={() => setDrvOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={drvForm.handleSubmit((v) => {
            setError(null);
            createDriver.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="d-code">
              Código
            </label>
            <input id="d-code" className="input" {...drvForm.register('code', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="d-name">
              Nome
            </label>
            <input id="d-name" className="input" {...drvForm.register('name', { required: true })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="d-lic">
                CNH
              </label>
              <input id="d-lic" className="input" {...drvForm.register('licenseNumber')} />
            </div>
            <div>
              <label className="label" htmlFor="d-cat">
                Categoria
              </label>
              <input id="d-cat" className="input" {...drvForm.register('licenseCategory')} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="d-exp">
              Validade CNH
            </label>
            <input id="d-exp" className="input" type="date" {...drvForm.register('licenseExpiresAt')} />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={createDriver.isPending}>
            Salvar
          </button>
        </form>
      </Modal>

      <Modal open={!!unavailId} title="Registrar indisponibilidade" onClose={() => setUnavailId(null)}>
        <form
          className="space-y-3"
          onSubmit={unavailForm.handleSubmit((v) => {
            setError(null);
            addUnavail.mutate({
              ...v,
              startsAt: new Date(v.startsAt).toISOString(),
              endsAt: new Date(v.endsAt).toISOString(),
            });
          })}
        >
          <div>
            <label className="label" htmlFor="u-reason">
              Motivo
            </label>
            <input id="u-reason" className="input" {...unavailForm.register('reason', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="u-start">
              Início
            </label>
            <input id="u-start" className="input" type="datetime-local" {...unavailForm.register('startsAt', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="u-end">
              Fim
            </label>
            <input id="u-end" className="input" type="datetime-local" {...unavailForm.register('endsAt', { required: true })} />
          </div>
          <button className="btn-primary w-full" type="submit" disabled={addUnavail.isPending}>
            Confirmar
          </button>
        </form>
      </Modal>
    </div>
  );
}
