import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import {
  FormModal,
  Pagination,
  StatusPill,
  fmtDate,
  fmtMoney,
  optNum,
  optStr,
  statusLabel,
  type FormValues,
} from '../../components/module-ui';
import {
  CONTRACT_STATUSES,
  CONTRACT_TYPE_LABELS,
  partnerLabel,
  typeOptions,
  type Contract,
  type Paginated,
  type PartnerOption,
} from './contract-types';

export function ContractsListPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const status = params.get('status') || '';
  const contractType = params.get('contractType') || '';
  const expiringInDays = params.get('expiringInDays') || '';

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setPage(1);
  };

  const q = useQuery({
    queryKey: ['contracts-list', { status, contractType, expiringInDays, search, page }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (status) qs.set('status', status);
      if (contractType) qs.set('contractType', contractType);
      if (expiringInDays) qs.set('expiringInDays', expiringInDays);
      if (search.trim()) qs.set('q', search.trim());
      return api<Paginated<Contract>>(`/contracts?${qs.toString()}`);
    },
  });

  const canCreate = hasPermission('contracts.contracts.create');
  const customersQ = useQuery({
    queryKey: ['customers-pick'],
    queryFn: () => api<{ data: PartnerOption[] }>('/customers?pageSize=100'),
    enabled: open && hasPermission('customers.read'),
  });
  const suppliersQ = useQuery({
    queryKey: ['suppliers-pick'],
    queryFn: () => api<{ data: PartnerOption[] }>('/suppliers?pageSize=100'),
    enabled: open && hasPermission('suppliers.read'),
  });
  const partnerOptions = [
    ...(customersQ.data?.data || []).map((p) => ({ value: p.id, label: `${partnerLabel(p)} (cliente)` })),
    ...(suppliersQ.data?.data || []).map((p) => ({ value: p.id, label: `${partnerLabel(p)} (fornecedor)` })),
  ];

  const create = useMutation({
    mutationFn: (v: FormValues) => {
      const autoRenew = v.autoRenew === 'true';
      return api<Contract>('/contracts', {
        method: 'POST',
        body: {
          title: v.title.trim(),
          contractType: v.contractType,
          primaryPartnerId: optStr(v.primaryPartnerId),
          totalValue: optNum(v.totalValue),
          currency: optStr(v.currency)?.toUpperCase(),
          startDate: optStr(v.startDate),
          endDate: optStr(v.endDate),
          noticeDays: optNum(v.noticeDays) !== undefined ? Math.round(optNum(v.noticeDays) as number) : undefined,
          autoRenew,
          renewalPeriodMonths:
            autoRenew && optNum(v.renewalPeriodMonths) !== undefined
              ? Math.round(optNum(v.renewalPeriodMonths) as number)
              : undefined,
          description: optStr(v.description),
          conditions: optStr(v.conditions),
        },
      });
    },
    onSuccess: async (c) => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['contracts-list'] });
      await qc.invalidateQueries({ queryKey: ['contracts-dashboard'] });
      if (c?.id) navigate(`/contracts/${c.id}`);
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Contratos"
        title="Contratos"
        description="Gestão do ciclo de vida de contratos: rascunho, revisão, vigência e encerramento."
        actions={
          canCreate ? (
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                setError(null);
                setOpen(true);
              }}
            >
              Novo contrato
            </button>
          ) : null
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="label" htmlFor="ct-f-q">
            Busca
          </label>
          <input
            id="ct-f-q"
            className="input"
            placeholder="Número ou título"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div>
          <label className="label" htmlFor="ct-f-status">
            Status
          </label>
          <Select
            id="ct-f-status"
            ariaLabel="Status"
            value={status}
            onChange={(v) => setFilter('status', v)}
            options={[
              { value: '', label: 'Todos' },
              ...CONTRACT_STATUSES.map((s) => ({ value: s, label: statusLabel(s) })),
            ]}
          />
        </div>
        <div>
          <label className="label" htmlFor="ct-f-type">
            Tipo
          </label>
          <Select
            id="ct-f-type"
            ariaLabel="Tipo"
            value={contractType}
            onChange={(v) => setFilter('contractType', v)}
            options={[
              { value: '', label: 'Todos' },
              ...typeOptions().map((o) => ({ value: o.value, label: o.label })),
            ]}
          />
        </div>
        <div>
          <label className="label" htmlFor="ct-f-exp">
            Vencimento
          </label>
          <Select
            id="ct-f-exp"
            ariaLabel="Vencimento"
            value={expiringInDays}
            onChange={(v) => setFilter('expiringInDays', v)}
            options={[
              { value: '', label: 'Qualquer' },
              { value: '30', label: 'Ativos vencendo em 30 dias' },
              { value: '60', label: 'Ativos vencendo em 60 dias' },
              { value: '90', label: 'Ativos vencendo em 90 dias' },
            ]}
          />
        </div>
      </div>

      <ErrorBanner message={q.isError ? queryErrorMessage(q.error) : null} />
      {q.isLoading ? <LoadingBlock /> : null}
      {!q.isLoading && !q.isError && !rows.length ? (
        <EmptyState title="Nenhum contrato encontrado" hint="Ajuste os filtros ou crie um novo contrato." />
      ) : null}
      {rows.length ? (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Número</th>
                  <th>Título</th>
                  <th>Tipo</th>
                  <th>Status</th>
                  <th>Valor</th>
                  <th>Vigência</th>
                  <th>Obrigações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs">
                      <Link className="text-accent hover:underline" to={`/contracts/${r.id}`}>
                        {r.number}
                      </Link>
                    </td>
                    <td>{r.title}</td>
                    <td>{CONTRACT_TYPE_LABELS[r.contractType] || r.contractType}</td>
                    <td>
                      <StatusPill status={r.status} />
                    </td>
                    <td>{fmtMoney(r.totalValue, r.currency)}</td>
                    <td>
                      {fmtDate(r.startDate)} → {fmtDate(r.endDate)}
                    </td>
                    <td>{r._count?.obligations ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={q.data?.meta} onPage={setPage} />
        </>
      ) : null}

      <FormModal
        open={open}
        title="Novo contrato"
        idPrefix="ct"
        size="xl"
        submitLabel="Criar contrato"
        pending={create.isPending}
        error={error}
        onClose={() => setOpen(false)}
        onSubmit={(v) => {
          const start = optStr(v.startDate);
          const end = optStr(v.endDate);
          if (start && end && end < start) {
            setError('A data de término deve ser igual ou posterior à data de início.');
            return;
          }
          if (v.autoRenew === 'true' && !optStr(v.renewalPeriodMonths)) {
            setError('Informe o período de renovação (meses) para renovação automática.');
            return;
          }
          setError(null);
          create.mutate(v);
        }}
        fields={[
          { name: 'title', label: 'Título', required: true, maxLength: 255, full: true },
          { name: 'contractType', label: 'Tipo', type: 'select', options: typeOptions(), required: true, defaultValue: 'CUSTOMER' },
          { name: 'primaryPartnerId', label: 'Parte principal', type: 'select', options: partnerOptions },
          { name: 'totalValue', label: 'Valor total', type: 'number', min: 0 },
          {
            name: 'currency',
            label: 'Moeda',
            defaultValue: 'BRL',
            maxLength: 3,
            pattern: /^[A-Za-z]{3}$/,
            patternMessage: 'Moeda: use 3 letras (ex.: BRL).',
          },
          { name: 'startDate', label: 'Início', type: 'date' },
          { name: 'endDate', label: 'Término', type: 'date' },
          { name: 'noticeDays', label: 'Aviso prévio (dias)', type: 'number', min: 0, max: 3650, step: '1', defaultValue: '30' },
          { name: 'renewalPeriodMonths', label: 'Período de renovação (meses)', type: 'number', min: 1, max: 240, step: '1' },
          { name: 'autoRenew', label: 'Renovação automática', type: 'checkbox' },
          { name: 'description', label: 'Descrição', type: 'textarea' },
          { name: 'conditions', label: 'Condições', type: 'textarea' },
        ]}
      />
    </div>
  );
}
