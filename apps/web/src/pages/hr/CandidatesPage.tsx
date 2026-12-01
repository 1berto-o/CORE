import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PageHeader } from '../../components/ui';
import { FormModal, fmtDate, optStr, Pagination } from '../../components/module-ui';
import { CPF_PATTERN, FilterSelect, HrStatus, HrTable, QueryState, SearchFilter, useCompanyField, usePick } from './hr-ui';
import { CANDIDATE_STATUS_LABELS, labelOptions, type Candidate, type Paginated } from './hr-types';

/** Creation dialog shared by the candidates list and the recruitment board. */
export function CandidateFormModal({
  open,
  onClose,
  defaultOpeningId,
}: {
  open: boolean;
  onClose: () => void;
  defaultOpeningId?: string;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const openings = usePick('openings', open);
  const company = useCompanyField(open);

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Candidate>('/hr/candidates', { method: 'POST', body }),
    onSuccess: async (c) => {
      onClose();
      await qc.invalidateQueries({ queryKey: ['hr-candidates'] });
      await qc.invalidateQueries({ queryKey: ['hr-board'] });
      await qc.invalidateQueries({ queryKey: ['hr-dashboard'] });
      if (c?.id) navigate(`/hr/candidates/${c.id}`);
    },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <FormModal
      open={open}
      title="Novo candidato"
      idPrefix="cd"
      submitLabel="Criar candidato"
      pending={create.isPending}
      error={error}
      onClose={onClose}
      fields={[
        ...company,
        { name: 'fullName', label: 'Nome completo', required: true, maxLength: 200, full: true },
        { name: 'email', label: 'E-mail', type: 'email', maxLength: 200 },
        { name: 'phone', label: 'Telefone', maxLength: 40 },
        {
          name: 'documentCpf',
          label: 'CPF',
          placeholder: '000.000.000-00',
          pattern: CPF_PATTERN,
          patternMessage: 'CPF: informe 11 dígitos (com ou sem pontuação).',
        },
        { name: 'openingId', label: 'Vaga', type: 'select', options: openings.options, defaultValue: defaultOpeningId ?? '' },
        { name: 'notes', label: 'Observações', type: 'textarea' },
      ]}
      onSubmit={(v) => {
        setError(null);
        create.mutate({
          companyId: optStr(v.companyId),
          fullName: v.fullName.trim(),
          email: optStr(v.email),
          phone: optStr(v.phone),
          documentCpf: optStr(v.documentCpf),
          openingId: optStr(v.openingId),
          notes: optStr(v.notes),
        });
      }}
    />
  );
}

export function CandidatesPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('hr.recruitment.manage');
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [openingId, setOpeningId] = useState('');

  const openings = usePick('openings');

  const q = useQuery({
    queryKey: ['hr-candidates', { page, search, status, openingId }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (search.trim()) qs.set('search', search.trim());
      if (status) qs.set('status', status);
      if (openingId) qs.set('openingId', openingId);
      return api<Paginated<Candidate>>(`/hr/candidates?${qs.toString()}`);
    },
  });
  const rows = q.data?.data ?? [];

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Candidatos"
        description="Banco de candidatos e acompanhamento do processo seletivo."
        actions={
          <>
            {hasPermission('hr.recruitment.read') ? (
              <Link className="btn-secondary" to="/hr/recruitment">
                Recrutamento
              </Link>
            ) : null}
            {canManage ? (
              <button className="btn-primary" type="button" onClick={() => setOpen(true)}>
                Novo candidato
              </button>
            ) : null}
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchFilter id="cd-f-q" value={search} placeholder="Nome, número ou e-mail" onChange={(v) => { setSearch(v); setPage(1); }} />
        <FilterSelect id="cd-f-status" label="Etapa" value={status} options={labelOptions(CANDIDATE_STATUS_LABELS)} onChange={(v) => { setStatus(v); setPage(1); }} />
        <FilterSelect id="cd-f-opening" label="Vaga" value={openingId} options={openings.options} onChange={(v) => { setOpeningId(v); setPage(1); }} />
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        empty={!rows.length}
        emptyTitle="Nenhum candidato encontrado"
        emptyHint={canManage ? 'Cadastre o primeiro candidato ou ajuste os filtros.' : undefined}
      />
      {rows.length ? (
        <>
          <HrTable heads={['Número', 'Nome', 'E-mail', 'Telefone', 'Vaga', 'Etapa', 'Cadastro']}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="font-mono text-xs">{r.number}</td>
                <td>
                  <Link className="text-accent hover:underline" to={`/hr/candidates/${r.id}`}>
                    {r.fullName}
                  </Link>
                </td>
                <td>{r.email || '—'}</td>
                <td>{r.phone || '—'}</td>
                <td>{r.opening?.title ?? '—'}</td>
                <td>
                  <HrStatus status={r.status} />
                </td>
                <td>{fmtDate(r.createdAt)}</td>
              </tr>
            ))}
          </HrTable>
          <Pagination meta={q.data?.meta} onPage={setPage} />
        </>
      ) : null}

      <CandidateFormModal open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
