import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect } from '../../components/Select';

type Carrier = {
  id: string;
  code: string;
  name: string;
  ownership: string;
  leadTimeDays: number;
  status: string;
  partner?: { legalName?: string; tradeName?: string };
};
type Partner = { id: string; legalName: string; tradeName?: string | null };
type Form = {
  partnerId: string;
  code: string;
  name: string;
  ownership: 'OWN' | 'THIRD_PARTY';
  leadTimeDays?: number;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
};

export function CarriersPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, control, handleSubmit, reset } = useForm<Form>({
    defaultValues: { ownership: 'THIRD_PARTY', leadTimeDays: 0 },
  });
  const q = useQuery({
    queryKey: ['carriers'],
    queryFn: () => api<{ data: Carrier[] }>('/carriers?pageSize=100'),
  });
  const partners = useQuery({
    queryKey: ['suppliers-for-carriers'],
    queryFn: () => api<{ data: Partner[] }>('/suppliers?pageSize=100'),
    enabled: open && hasPermission('carriers.manage'),
  });
  const create = useMutation({
    mutationFn: (body: Form) =>
      api('/carriers', {
        method: 'POST',
        body: { ...body, leadTimeDays: Number(body.leadTimeDays || 0) },
      }),
    onSuccess: async () => {
      setOpen(false);
      reset({ ownership: 'THIRD_PARTY', leadTimeDays: 0 });
      await qc.invalidateQueries({ queryKey: ['carriers'] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const toggle = useMutation({
    mutationFn: (row: Carrier) =>
      api(`/carriers/${row.id}`, {
        method: 'PATCH',
        body: { status: row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' },
      }),
    onSuccess: async () => qc.invalidateQueries({ queryKey: ['carriers'] }),
    onError: (e: Error) => setError(e.message),
  });
  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Logística"
        title="Transportadoras"
        description="Próprias e terceirizadas vinculadas a parceiros comerciais."
        actions={
          hasPermission('carriers.manage') ? (
            <button className="btn-primary" type="button" onClick={() => { setError(null); setOpen(true); }}>
              Nova transportadora
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length && !q.isError ? <EmptyState title="Nenhuma transportadora" hint="Cadastre a primeira para cotar fretes e montar cargas." /> : null}
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Nome</th>
                <th>Parceiro</th>
                <th>Tipo</th>
                <th>Prazo</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">
                    <Link className="text-accent hover:underline" to={`/carriers/${r.id}`}>
                      {r.code}
                    </Link>
                  </td>
                  <td>{r.name}</td>
                  <td>{r.partner?.tradeName || r.partner?.legalName || '—'}</td>
                  <td>{r.ownership}</td>
                  <td>{r.leadTimeDays}d</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="text-right">
                    {hasPermission('carriers.manage') ? (
                      <button className="btn-ghost text-xs" type="button" onClick={() => toggle.mutate(r)}>
                        {r.status === 'ACTIVE' ? 'Desativar' : 'Ativar'}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <Modal open={open} title="Nova transportadora" onClose={() => setOpen(false)} size="lg">
        <ErrorBanner message={error} />
        <form
          className="space-y-3"
          onSubmit={handleSubmit((v) => {
            setError(null);
            create.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="c-partner">
              Fornecedor / parceiro
            </label>
            <FormSelect
              id="c-partner"
              control={control}
              name="partnerId"
              rules={{ required: true }}
              ariaLabel="Fornecedor / parceiro"
              loading={partners.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...(partners.data?.data || []).map((p) => ({ value: p.id, label: p.tradeName || p.legalName })),
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="c-code">
                Código
              </label>
              <input id="c-code" className="input" {...register('code', { required: true })} />
            </div>
            <div>
              <label className="label" htmlFor="c-own">
                Tipo
              </label>
              <FormSelect
                id="c-own"
                control={control}
                name="ownership"
                ariaLabel="Tipo"
                options={[
                  { value: 'THIRD_PARTY', label: 'Terceirizada' },
                  { value: 'OWN', label: 'Própria' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="c-name">
              Nome operacional
            </label>
            <input id="c-name" className="input" {...register('name', { required: true })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="c-lead">
                Lead time (dias)
              </label>
              <input id="c-lead" className="input" type="number" min={0} {...register('leadTimeDays', { valueAsNumber: true })} />
            </div>
            <div>
              <label className="label" htmlFor="c-phone">
                Telefone
              </label>
              <input id="c-phone" className="input" {...register('contactPhone')} />
            </div>
            <div>
              <label className="label" htmlFor="c-email">
                E-mail
              </label>
              <input id="c-email" className="input" type="email" {...register('contactEmail')} />
            </div>
          </div>
          <button className="btn-primary w-full" disabled={create.isPending} type="submit">
            {create.isPending ? 'Salvando...' : 'Salvar'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
