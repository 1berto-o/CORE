import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import clsx from 'clsx';
import { api } from '../../lib/api';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { fmtDateTime, Pagination } from '../../components/module-ui';
import type { WorkflowNotificationItem } from './workflow-types';

export function WorkflowNotificationsPage() {
  const qc = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);

  const q = useQuery({
    queryKey: ['workflow-notifications', unreadOnly, page],
    queryFn: () =>
      api<{
        data: WorkflowNotificationItem[];
        unreadCount: number;
        meta: { page: number; totalPages: number; total: number };
      }>(`/workflows/notifications?page=${page}&pageSize=20&unreadOnly=${unreadOnly ? 'true' : 'false'}`),
  });

  const readOneMut = useMutation({
    mutationFn: (id: string) => api(`/workflows/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['workflow-notifications'] }),
  });

  const readAllMut = useMutation({
    mutationFn: () => api('/workflows/notifications/read-all', { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['workflow-notifications'] }),
  });

  return (
    <div>
      <PageHeader
        eyebrow="BPM & Workflows"
        title="Notificações Internas"
        description="Caixa de notificações de atribuições, aprovações, vencimentos de SLA e conclusões."
        actions={
          <button
            type="button"
            className="btn-secondary"
            disabled={!q.data || q.data.unreadCount === 0 || readAllMut.isPending}
            onClick={() => readAllMut.mutate()}
          >
            <CheckCheck size={15} />
            Marcar todas como lidas ({q.data?.unreadCount ?? 0})
          </button>
        }
      />

      <div className="mb-4 flex items-center gap-3 text-xs">
        <label className="flex items-center gap-2 text-ink">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => {
              setPage(1);
              setUnreadOnly(e.target.checked);
            }}
          />
          Exibir apenas não lidas
        </label>
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}

      {q.data && q.data.data.length === 0 ? (
        <EmptyState title="Sem notificações" icon={<Bell size={28} />} />
      ) : null}

      {q.data && q.data.data.length > 0 ? (
        <div className="card-panel divide-y divide-line/60">
          {q.data.data.map((n) => (
            <div
              key={n.id}
              className={clsx(
                'flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 text-sm',
                !n.isRead && 'bg-accent/[0.04]',
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {!n.isRead ? <span className="h-2 w-2 rounded-full bg-accent" /> : null}
                  <span className="font-medium text-ink">{n.title}</span>
                  <span className="badge-neutral text-[10px]">{n.kind}</span>
                </div>
                <p className="mt-1 text-xs text-ink-muted">{n.message}</p>
                <p className="mt-1 text-[11px] text-ink-faint">{fmtDateTime(n.createdAt)}</p>
              </div>
              <div className="flex items-center gap-2">
                {n.instanceId ? (
                  <Link className="btn-secondary px-2.5 py-1 text-xs" to={`/workflow/instances/${n.instanceId}`}>
                    <ExternalLink size={12} />
                    Ver Processo
                  </Link>
                ) : null}
                {n.taskId ? (
                  <Link className="btn-secondary px-2.5 py-1 text-xs" to="/workflow/tasks">
                    Ir para Tarefa
                  </Link>
                ) : null}
                {!n.isRead ? (
                  <button
                    type="button"
                    className="btn-ghost px-2.5 py-1 text-xs"
                    onClick={() => readOneMut.mutate(n.id)}
                  >
                    Marcar lida
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <Pagination meta={q.data?.meta} onPage={setPage} />
    </div>
  );
}
