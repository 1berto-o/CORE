import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../components/ui';
import { FormSelect } from '../components/Select';

type User = { id: string; name: string; email: string; status: string; lastLoginAt?: string };
type Role = { id: string; name: string; code: string };

type Form = { name: string; email: string; password: string; roleId?: string };

type UsersResponse = {
  data: User[];
  meta?: { total: number; page: number; pageSize: number; totalPages: number };
};

export function UsersPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const { register, control, handleSubmit, reset } = useForm<Form>();

  const users = useQuery({
    queryKey: ['users', search, page],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (search.trim()) qs.set('search', search.trim());
      return api<UsersResponse>(`/users?${qs.toString()}`);
    },
  });
  const roles = useQuery({
    queryKey: ['roles'],
    queryFn: () => api<{ data: Role[] }>('/roles'),
    enabled: hasPermission('roles.read'),
  });

  const create = useMutation({
    mutationFn: async (body: Form) => {
      const payload: Record<string, unknown> = {
        name: body.name,
        email: body.email,
        password: body.password,
      };
      if (body.roleId) payload.roles = [{ roleId: body.roleId }];
      return api('/users', { method: 'POST', body: payload });
    },
    onSuccess: async () => {
      setOpen(false);
      reset();
      await qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const totalPages = users.data?.meta?.totalPages ?? 1;

  return (
    <div>
      <PageHeader
        title="Usuários"
        description="Contas com acesso à organização ativa."
        actions={
          hasPermission('users.create') ? (
            <button className="btn-primary" type="button" onClick={() => setOpen(true)}>
              Novo usuário
            </button>
          ) : null
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <input
          className="input w-full max-w-xs"
          placeholder="Buscar por nome ou e-mail..."
          aria-label="Buscar usuários"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        {users.data?.meta ? (
          <span className="text-xs text-ink-muted tabular-nums">
            {users.data.meta.total} registro(s) • Página {page} de {Math.max(1, totalPages)}
          </span>
        ) : null}
      </div>
      {users.isLoading ? <LoadingBlock /> : null}
      {!users.isLoading && !users.data?.data?.length ? <EmptyState title="Nenhum usuário" /> : null}
      {users.data?.data?.length ? (
        <div className="space-y-3">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>E-mail</th>
                  <th>Status</th>
                  <th>Último acesso</th>
                </tr>
              </thead>
              <tbody>
                {users.data.data.map((u) => (
                  <tr key={u.id}>
                    <td className="font-medium">{u.name}</td>
                    <td>{u.email}</td>
                    <td>
                      <StatusBadge status={u.status} />
                    </td>
                    <td>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('pt-BR') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 ? (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Anterior
              </button>
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Próxima
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <Modal open={open} title="Cadastrar usuário" onClose={() => setOpen(false)}>
        <ErrorBanner message={error} />
        <form
          className="space-y-3"
          onSubmit={handleSubmit((values) => {
            setError(null);
            create.mutate(values);
          })}
        >
          <div>
            <label className="label" htmlFor="user-name">Nome</label>
            <input id="user-name" className="input" {...register('name', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="user-email">E-mail</label>
            <input id="user-email" className="input" type="email" {...register('email', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="user-password">Senha temporária</label>
            <input id="user-password" className="input" type="password" {...register('password', { required: true, minLength: 8 })} />
          </div>
          <div>
            <label className="label" htmlFor="user-roleId">Papel inicial</label>
            <FormSelect
              id="user-roleId"
              control={control}
              name="roleId"
              ariaLabel="Papel inicial"
              loading={roles.isLoading}
              options={[
                { value: '', label: 'Nenhum' },
                ...(roles.data?.data || []).map((r) => ({ value: r.id, label: r.name })),
              ]}
            />
          </div>
          <button className="btn-primary w-full" disabled={create.isPending} type="submit">
            {create.isPending ? 'Salvando...' : 'Salvar'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
