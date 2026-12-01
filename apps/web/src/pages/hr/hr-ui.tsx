import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock } from '../../components/ui';
import type { FieldDef } from '../../components/module-ui';
import { ALL_STATUS_LABELS, type Paginated } from './hr-types';

/* ───────────── status pill ───────────── */

const GOOD = new Set(['ACTIVE', 'APPROVED', 'COMPLETED', 'HIRED', 'FILLED', 'OFFER']);
const BAD = new Set(['INACTIVE', 'REJECTED', 'CANCELLED', 'TERMINATED', 'WITHDRAWN', 'CLOSED']);
const WARN = new Set(['DRAFT', 'SUBMITTED', 'PENDING', 'PENDING_APPROVAL', 'ON_LEAVE', 'SUSPENDED', 'FROZEN', 'SCREENING', 'INTERVIEW']);

export function HrStatus({ status }: { status: string }) {
  const cls = GOOD.has(status)
    ? 'badge-active'
    : BAD.has(status)
      ? 'badge-inactive'
      : WARN.has(status)
        ? 'badge-warn'
        : 'badge-neutral';
  return <span className={cls}>{ALL_STATUS_LABELS[status] ?? status}</span>;
}

/* ───────────── table / query state ───────────── */

export function HrTable({ heads, children }: { heads: string[]; children: React.ReactNode }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Renders the standard loading / error / empty blocks for a list query. */
export function QueryState({
  isLoading,
  isError,
  error,
  empty,
  emptyTitle,
  emptyHint,
}: {
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  empty: boolean;
  emptyTitle: string;
  emptyHint?: string;
}) {
  return (
    <>
      <ErrorBanner message={isError ? queryErrorMessage(error) : null} />
      {isLoading ? <LoadingBlock /> : null}
      {!isLoading && !isError && empty ? <EmptyState title={emptyTitle} hint={emptyHint} /> : null}
    </>
  );
}

export function FilterSelect({
  id,
  label,
  value,
  options,
  onChange,
  allLabel = 'Todos',
}: {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
  allLabel?: string;
}) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function SearchFilter({
  id,
  value,
  onChange,
  placeholder = 'Buscar...',
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        Busca
      </label>
      <input id={id} className="input" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Msg({ tone, children }: { tone: 'warn' | 'ok'; children: React.ReactNode }) {
  return (
    <div
      className={clsx(
        'mb-4 rounded-lg border px-4 py-3 text-sm',
        tone === 'warn' ? 'border-warn/40 bg-warn/10 text-warn' : 'border-success/40 bg-success/10 text-success',
      )}
      role="status"
    >
      {children}
    </div>
  );
}

/* ───────────── lookups (selects) ───────────── */

type PickRow = { id: string } & Record<string, unknown>;
type PickKind =
  | 'departments'
  | 'jobRoles'
  | 'positions'
  | 'schedules'
  | 'employees'
  | 'competencies'
  | 'openings'
  | 'projects'
  | 'branches';

const s = (v: unknown) => (v === undefined || v === null ? '' : String(v));

const PICKS: Record<PickKind, { path: string; perm: string; label: (r: PickRow) => string }> = {
  departments: { path: '/hr/departments?status=ACTIVE', perm: 'hr.departments.read', label: (r) => `${s(r.code)} — ${s(r.name)}` },
  jobRoles: { path: '/hr/job-roles?status=ACTIVE', perm: 'hr.positions.read', label: (r) => `${s(r.code)} — ${s(r.name)}` },
  positions: { path: '/hr/positions', perm: 'hr.positions.read', label: (r) => `${s(r.code)} — ${s(r.title)}` },
  schedules: { path: '/hr/work-schedules?status=ACTIVE', perm: 'hr.schedules.read', label: (r) => `${s(r.code)} — ${s(r.name)}` },
  employees: { path: '/hr/employees', perm: 'hr.employees.read', label: (r) => `${s(r.number)} — ${s(r.fullName)}` },
  competencies: { path: '/hr/competencies?status=ACTIVE', perm: 'hr.competencies.read', label: (r) => `${s(r.code)} — ${s(r.name)}` },
  openings: { path: '/hr/openings?isOpen=true', perm: 'hr.recruitment.read', label: (r) => s(r.title) },
  projects: { path: '/projects', perm: 'projects.projects.read', label: (r) => `${s(r.number)} — ${s(r.name)}` },
  branches: { path: '/branches', perm: 'branches.read', label: (r) => s(r.name) },
};

export type Pick = {
  rows: PickRow[];
  options: Array<{ value: string; label: string }>;
  labelOf: (id?: string | null) => string;
  isLoading: boolean;
};

export function usePick(kind: PickKind, enabled = true): Pick {
  const { hasPermission } = useAuth();
  const cfg = PICKS[kind];
  const allowed = enabled && hasPermission(cfg.perm);
  const q = useQuery({
    queryKey: ['hr-pick', kind],
    queryFn: () => api<Paginated<PickRow>>(`${cfg.path}${cfg.path.includes('?') ? '&' : '?'}pageSize=100`),
    enabled: allowed,
    staleTime: 30_000,
  });
  const rows = q.data?.data ?? [];
  const options = rows.map((r) => ({ value: r.id, label: cfg.label(r) }));
  const map = new Map(options.map((o) => [o.value, o.label]));
  return { rows, options, labelOf: (id) => (id ? (map.get(id) ?? id.slice(0, 8)) : '—'), isLoading: q.isLoading };
}

/**
 * Employees / requisitions / candidates are created in the active company. When the session has no
 * company selected, a company picker is required (the API answers 400 otherwise).
 */
export function useCompanyField(enabled: boolean): FieldDef[] {
  const { session, hasPermission } = useAuth();
  const needed = !session?.context.companyId;
  const q = useQuery({
    queryKey: ['hr-pick', 'companies'],
    queryFn: () =>
      api<Paginated<{ id: string; legalName: string; tradeName?: string }>>('/companies?pageSize=100'),
    enabled: enabled && needed && hasPermission('companies.read'),
    staleTime: 30_000,
  });
  if (!needed) return [];
  return [
    {
      name: 'companyId',
      label: 'Empresa',
      type: 'select',
      required: true,
      options: (q.data?.data ?? []).map((c) => ({ value: c.id, label: c.tradeName || c.legalName })),
      hint: 'Selecione a empresa (nenhuma empresa ativa no contexto).',
    },
  ];
}

/* ───────────── misc helpers ───────────── */

export function numOrUndef(v?: string): number | undefined {
  if (v === undefined || v.trim() === '') return undefined;
  const n = Number(v.replace(',', '.'));
  return Number.isNaN(n) ? undefined : n;
}

export function intOrUndef(v?: string): number | undefined {
  const n = numOrUndef(v);
  return n === undefined ? undefined : Math.trunc(n);
}

/** Returns an error message when end < start (both ISO dates, optional). */
export function dateOrderError(start?: string, end?: string, message = 'A data final deve ser igual ou posterior à inicial.') {
  if (start && end && end < start) return message;
  return null;
}

export function formatCpf(v?: string | null): string {
  if (!v) return '—';
  const d = v.replace(/\D/g, '');
  return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : v;
}

export const CPF_PATTERN = /^(\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/;
export const CURRENCY_PATTERN = /^[A-Za-z]{3}$/;

export function invalidateAll(qc: { invalidateQueries: (opts: { queryKey: unknown[] }) => Promise<void> }, keys: string[][]) {
  return Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k })));
}
