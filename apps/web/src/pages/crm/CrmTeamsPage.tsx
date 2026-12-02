import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, StatusBadge } from '../../components/ui';
import { FormSelect } from '../../components/Select';
import type { CrmTeam, Paginated } from './crm-types';

export function CrmTeamsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [teamOpen, setTeamOpen] = useState(false);
  const [memberOpen, setMemberOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['crm-teams'],
    queryFn: () => api<CrmTeam[] | Paginated<CrmTeam>>('/crm/teams'),
  });

  const teamForm = useForm<{ code: string; name: string }>();
  const memberForm = useForm<{ userId: string; role: 'LEADER' | 'MEMBER' }>({
    defaultValues: { role: 'MEMBER' },
  });

  const usersQ = useQuery({
    queryKey: ['users-teams'],
    queryFn: () => api<{ data: Array<{ id: string; name?: string; email: string }> }>('/users?pageSize=100'),
    enabled: !!memberOpen,
  });

  const createTeam = useMutation({
    mutationFn: (body: { code: string; name: string }) => api('/crm/teams', { method: 'POST', body }),
    onSuccess: async () => {
      setTeamOpen(false);
      teamForm.reset();
      await qc.invalidateQueries({ queryKey: ['crm-teams'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const addMember = useMutation({
    mutationFn: ({ teamId, userId, role }: { teamId: string; userId: string; role: string }) =>
      api(`/crm/teams/${teamId}/members`, { method: 'POST', body: { userId, role } }),
    onSuccess: async () => {
      setMemberOpen(null);
      memberForm.reset({ role: 'MEMBER' });
      await qc.invalidateQueries({ queryKey: ['crm-teams'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = Array.isArray(q.data) ? q.data : q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="CRM"
        title="Equipes comerciais"
        description="Agrupamento de vendedores e carteiras."
        actions={
          hasPermission('crm.teams.manage') ? (
            <button className="btn-primary" type="button" onClick={() => { setError(null); setTeamOpen(true); }}>
              Nova equipe
            </button>
          ) : null
        }
      />
      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : error} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !rows.length && !q.isError ? <EmptyState title="Nenhuma equipe" /> : null}
      <div className="space-y-4">
        {rows.map((team) => (
          <div className="card-panel p-4" key={team.id}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold">{team.name}</h2>
                {team.status ? <StatusBadge status={team.status} /> : null}
              </div>
              {hasPermission('crm.teams.manage') ? (
                <button
                  className="btn-secondary text-xs"
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMemberOpen(team.id);
                  }}
                >
                  Adicionar membro
                </button>
              ) : null}
            </div>
            {(team.members || []).length ? (
              <ul className="list-disc pl-5 text-sm text-ink-muted">
                {(team.members || []).map((m) => (
                  <li key={m.id}>{m.user?.name || m.user?.email || m.userId}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-faint">Sem membros</p>
            )}
          </div>
        ))}
      </div>

      <Modal open={teamOpen} title="Nova equipe" onClose={() => setTeamOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={teamForm.handleSubmit((v) => {
            setError(null);
            createTeam.mutate(v);
          })}
        >
          <div>
            <label className="label" htmlFor="tm-code">
              Código
            </label>
            <input id="tm-code" className="input" {...teamForm.register('code', { required: true })} />
          </div>
          <div>
            <label className="label" htmlFor="tm-name">
              Nome
            </label>
            <input id="tm-name" className="input" {...teamForm.register('name', { required: true })} />
          </div>
          <button className="btn-primary" type="submit" disabled={createTeam.isPending}>
            Criar equipe
          </button>
        </form>
      </Modal>

      <Modal open={!!memberOpen} title="Adicionar membro" onClose={() => setMemberOpen(null)}>
        <form
          className="space-y-3"
          onSubmit={memberForm.handleSubmit((v) => {
            if (!memberOpen) return;
            setError(null);
            addMember.mutate({ teamId: memberOpen, userId: v.userId, role: v.role });
          })}
        >
          <div>
            <label className="label" htmlFor="tm-user">
              Usuário
            </label>
            <FormSelect
              id="tm-user"
              control={memberForm.control}
              name="userId"
              rules={{ required: true }}
              ariaLabel="Usuário"
              loading={usersQ.isLoading}
              options={[
                { value: '', label: 'Selecione' },
                ...(usersQ.data?.data || []).map((u) => ({ value: u.id, label: u.name || u.email })),
              ]}
            />
          </div>
          <div>
            <label className="label" htmlFor="tm-role">
              Papel
            </label>
            <FormSelect
              id="tm-role"
              control={memberForm.control}
              name="role"
              ariaLabel="Papel"
              options={[
                { value: 'MEMBER', label: 'Membro' },
                { value: 'LEADER', label: 'Líder' },
              ]}
            />
          </div>
          <button className="btn-primary" type="submit" disabled={addMember.isPending}>
            Adicionar
          </button>
        </form>
      </Modal>
    </div>
  );
}