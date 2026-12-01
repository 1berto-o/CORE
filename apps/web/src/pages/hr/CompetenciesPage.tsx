import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PageHeader } from '../../components/ui';
import { ConfirmModal, FormModal, optStr, Pagination, type FormValues } from '../../components/module-ui';
import { FilterSelect, HrStatus, HrTable, QueryState, SearchFilter } from './hr-ui';
import { ENTITY_STATUS_LABELS, labelOptions, type Competency, type Paginated } from './hr-types';

export function CompetenciesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission('hr.competencies.manage');
  const [modal, setModal] = useState<{ kind: 'create' } | { kind: 'edit'; row: Competency } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; name: string; body: Record<string, unknown> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');

  const q = useQuery({
    queryKey: ['hr-competencies', { page, search, status, category }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (search.trim()) qs.set('search', search.trim());
      if (status) qs.set('status', status);
      if (category.trim()) qs.set('category', category.trim());
      return api<Paginated<Competency>>(`/hr/competencies?${qs.toString()}`);
    },
  });

  const save = useMutation({
    mutationFn: (a: { id?: string; body: Record<string, unknown> }) =>
      a.id
        ? api(`/hr/competencies/${a.id}`, { method: 'PATCH', body: a.body })
        : api('/hr/competencies', { method: 'POST', body: a.body }),
    onSuccess: async () => {
      setModal(null);
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['hr-competencies'] });
      await qc.invalidateQueries({ queryKey: ['hr-pick'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data ?? [];
  const edit = modal?.kind === 'edit' ? modal.row : null;

  const submit = (v: FormValues) => {
    setError(null);
    const body: Record<string, unknown> = {
      name: v.name.trim(),
      category: optStr(v.category),
      description: optStr(v.description),
    };
    if (edit) {
      body.status = v.status || undefined;
      if (edit.status === 'ACTIVE' && v.status === 'INACTIVE') {
        setModal(null);
        setConfirm({ id: edit.id, name: edit.name, body });
        return;
      }
      save.mutate({ id: edit.id, body });
    } else {
      body.code = v.code.trim();
      save.mutate({ body });
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Competências"
        description="Catálogo de competências usado em cargos, avaliações e planos de desenvolvimento."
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
              Nova competência
            </button>
          ) : null
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchFilter id="cp-f-q" value={search} placeholder="Código ou nome" onChange={(v) => { setSearch(v); setPage(1); }} />
        <div>
          <label className="label" htmlFor="cp-f-cat">
            Categoria
          </label>
          <input id="cp-f-cat" className="input" value={category} placeholder="Ex.: Técnica" onChange={(e) => { setCategory(e.target.value); setPage(1); }} />
        </div>
        <FilterSelect id="cp-f-status" label="Situação" value={status} options={labelOptions(ENTITY_STATUS_LABELS, ['ACTIVE', 'INACTIVE'])} onChange={(v) => { setStatus(v); setPage(1); }} />
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        empty={!rows.length}
        emptyTitle="Nenhuma competência encontrada"
        emptyHint={canManage ? 'Cadastre as competências da organização.' : undefined}
      />
      {rows.length ? (
        <>
          <HrTable heads={['Código', 'Nome', 'Categoria', 'Descrição', 'Situação', ...(canManage ? ['Ações'] : [])]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="font-mono text-xs">{r.code}</td>
                <td>{r.name}</td>
                <td>{r.category || '—'}</td>
                <td className="max-w-xs truncate" title={r.description ?? ''}>
                  {r.description || '—'}
                </td>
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
        open={modal !== null}
        title={edit ? 'Editar competência' : 'Nova competência'}
        idPrefix="cp"
        submitLabel={edit ? 'Salvar' : 'Criar competência'}
        pending={save.isPending}
        error={error}
        onClose={() => setModal(null)}
        onSubmit={submit}
        fields={[
          ...(edit ? [] : [{ name: 'code', label: 'Código', required: true, maxLength: 40 }]),
          { name: 'name', label: 'Nome', required: true, maxLength: 200, defaultValue: edit?.name ?? '' },
          { name: 'category', label: 'Categoria', maxLength: 120, defaultValue: edit?.category ?? '' },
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
          { name: 'description', label: 'Descrição', type: 'textarea' as const, defaultValue: edit?.description ?? '' },
        ]}
      />

      <ConfirmModal
        open={!!confirm}
        title="Inativar competência"
        message={`Confirma a inativação da competência "${confirm?.name ?? ''}"? Ela não poderá ser usada em novas avaliações.`}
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
