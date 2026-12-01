import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PageHeader } from '../../components/ui';
import { ConfirmModal, FormModal, optStr, Pagination, type FormValues } from '../../components/module-ui';
import { FilterSelect, HrStatus, HrTable, QueryState, SearchFilter, useCompanyField, usePick } from './hr-ui';
import { ENTITY_STATUS_LABELS, labelOptions, type Department, type Paginated } from './hr-types';

export function DepartmentsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('hr.departments.manage');
  const [modal, setModal] = useState<{ kind: 'create' } | { kind: 'edit'; row: Department } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; name: string; body: Record<string, unknown> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const open = modal !== null;
  const parents = usePick('departments', open);
  const company = useCompanyField(modal?.kind === 'create');

  const q = useQuery({
    queryKey: ['hr-departments', { page, search, status }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (search.trim()) qs.set('search', search.trim());
      if (status) qs.set('status', status);
      return api<Paginated<Department>>(`/hr/departments?${qs.toString()}`);
    },
  });

  const save = useMutation({
    mutationFn: (a: { id?: string; body: Record<string, unknown> }) =>
      a.id
        ? api(`/hr/departments/${a.id}`, { method: 'PATCH', body: a.body })
        : api('/hr/departments', { method: 'POST', body: a.body }),
    onSuccess: async () => {
      setModal(null);
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['hr-departments'] });
      await qc.invalidateQueries({ queryKey: ['hr-pick'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data ?? [];
  const edit = modal?.kind === 'edit' ? modal.row : null;

  const submit = (v: FormValues) => {
    setError(null);
    if (edit) {
      const body = {
        name: v.name.trim(),
        description: optStr(v.description),
        parentId: v.parentId || null,
        status: v.status || undefined,
      };
      if (edit.status === 'ACTIVE' && v.status === 'INACTIVE') {
        setModal(null);
        setConfirm({ id: edit.id, name: edit.name, body });
        return;
      }
      save.mutate({ id: edit.id, body });
    } else {
      save.mutate({
        body: {
          companyId: optStr(v.companyId),
          code: v.code.trim(),
          name: v.name.trim(),
          description: optStr(v.description),
          parentId: optStr(v.parentId),
        },
      });
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Departamentos"
        description="Estrutura organizacional hierárquica da empresa."
        actions={
          canManage ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setModal({ kind: 'create' });
              }}
            >
              Novo departamento
            </button>
          ) : null
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchFilter id="dep-f-q" value={search} placeholder="Código ou nome" onChange={(v) => { setSearch(v); setPage(1); }} />
        <FilterSelect
          id="dep-f-status"
          label="Situação"
          value={status}
          options={labelOptions(ENTITY_STATUS_LABELS, ['ACTIVE', 'INACTIVE'])}
          onChange={(v) => { setStatus(v); setPage(1); }}
        />
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        empty={!rows.length}
        emptyTitle="Nenhum departamento encontrado"
        emptyHint={canManage ? 'Crie o primeiro departamento para estruturar a organização.' : undefined}
      />
      {rows.length ? (
        <>
          <HrTable heads={['Código', 'Nome', 'Departamento pai', 'Colaboradores', 'Subdepartamentos', 'Situação', ...(canManage ? ['Ações'] : [])]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="font-mono text-xs">{r.code}</td>
                <td>{r.name}</td>
                <td>{r.parent?.name ?? '—'}</td>
                <td>{r._count?.employees ?? 0}</td>
                <td>{r._count?.children ?? 0}</td>
                <td>
                  <HrStatus status={r.status} />
                </td>
                {canManage ? (
                  <td>
                    <button
                      className="text-accent hover:underline"
                      type="button"
                      onClick={() => {
                        setError(null);
                        setModal({ kind: 'edit', row: r });
                      }}
                    >
                      Editar
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </HrTable>
          <Pagination meta={q.data?.meta} onPage={setPage} />
        </>
      ) : null}

      <FormModal
        open={open}
        title={edit ? 'Editar departamento' : 'Novo departamento'}
        idPrefix="dep"
        submitLabel={edit ? 'Salvar' : 'Criar departamento'}
        pending={save.isPending}
        error={error}
        onClose={() => setModal(null)}
        onSubmit={submit}
        fields={[
          ...(edit ? [] : company),
          ...(edit ? [] : [{ name: 'code', label: 'Código', required: true, maxLength: 40 }]),
          { name: 'name', label: 'Nome', required: true, maxLength: 200, defaultValue: edit?.name ?? '' },
          {
            name: 'parentId',
            label: 'Departamento pai',
            type: 'select',
            options: parents.options.filter((o) => o.value !== edit?.id),
            defaultValue: edit?.parentId ?? '',
          },
          ...(edit
            ? [
                {
                  name: 'status',
                  label: 'Situação',
                  type: 'select' as const,
                  required: true,
                  defaultValue: edit.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
                  options: labelOptions(ENTITY_STATUS_LABELS, ['ACTIVE', 'INACTIVE']),
                },
              ]
            : []),
          { name: 'description', label: 'Descrição', type: 'textarea', defaultValue: edit?.description ?? '' },
        ]}
      />

      <ConfirmModal
        open={!!confirm}
        title="Inativar departamento"
        message={`Confirma a inativação do departamento "${confirm?.name ?? ''}"? Ele deixará de ser oferecido em novos cadastros.`}
        confirmLabel="Inativar"
        danger
        pending={save.isPending}
        error={error}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && save.mutate({ id: confirm.id, body: confirm.body })}
      />
    </div>
  );
}
