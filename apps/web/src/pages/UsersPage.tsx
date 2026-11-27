import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../components/ui';

type User = { id: string; name: string; email: string; status: string; lastLoginAt?: string };
type Role = { id: string; name: string; code: string };

type Form = { name: string; email: string; password: string; roleId?: string };

export function UsersPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, reset } = useForm<Form>();

  const users = useQuery({
    queryKey: ['users'],
    queryFn: () => api<{ data: User[] }>('/users'),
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
      {users.isLoading ? <LoadingBlock /> : null}
      {!users.isLoading && !users.data?.data?.length ? <EmptyState title="Nenhum usuário" /> : null}
      {users.data?.data?.length ? (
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
            <select id="user-roleId" className="input" {...register('roleId')}>
              <option value="">Nenhum</option>
              {(roles.data?.data || []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <button className="btn-primary w-full" disabled={create.isPending} type="submit">
            {create.isPending ? 'Salvando...' : 'Salvar'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
