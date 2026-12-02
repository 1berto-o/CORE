import clsx from 'clsx';
import { useState } from 'react';
import { Select } from './Select';
import { ErrorBanner, Modal } from './ui';

/* ───────────── formatting helpers ───────────── */

export function fmtDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  // Dates are stored as DATE (UTC midnight); render in UTC to avoid off-by-one.
  return d.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
}

export function fmtDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR');
}

export function fmtMoney(value?: string | number | null, currency = 'BRL'): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return '—';
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

export function fmtNumber(value?: string | number | null, digits = 2): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return '—';
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(n);
}

export function toDateInput(value?: string | null): string {
  if (!value) return '';
  return value.slice(0, 10);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function optStr(v?: string): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

export function optNum(v?: string): number | undefined {
  if (v === undefined || v.trim() === '') return undefined;
  const n = Number(v.replace(',', '.'));
  return Number.isNaN(n) ? undefined : n;
}

/* ───────────── status pill ───────────── */

const STATUS_LABELS: Record<string, string> = {
  // projects
  DRAFT: 'Rascunho',
  PLANNING: 'Planejamento',
  APPROVED: 'Aprovado',
  IN_PROGRESS: 'Em andamento',
  ON_HOLD: 'Em espera',
  COMPLETED: 'Concluído',
  CANCELLED: 'Cancelado',
  // tasks
  TODO: 'A fazer',
  BLOCKED: 'Bloqueada',
  DONE: 'Concluída',
  // timesheets
  SUBMITTED: 'Enviada',
  REJECTED: 'Rejeitada',
  // risks / issues / changes
  OPEN: 'Aberto',
  MITIGATING: 'Mitigando',
  CLOSED: 'Fechado',
  ACCEPTED: 'Aceito',
  RESOLVED: 'Resolvido',
  IMPLEMENTED: 'Implementada',
  // contracts
  IN_REVIEW: 'Em revisão',
  ACTIVE: 'Ativo',
  SUSPENDED: 'Suspenso',
  EXPIRED: 'Expirado',
  TERMINATED: 'Encerrado',
  RENEWED: 'Renovado',
  // obligations
  PENDING: 'Pendente',
  FULFILLED: 'Cumprida',
  OVERDUE: 'Atrasada',
  WAIVED: 'Dispensada',
  BREACHED: 'Violada',
  // amendments
  APPLIED: 'Aplicado',
  // priorities
  LOW: 'Baixa',
  MEDIUM: 'Média',
  HIGH: 'Alta',
  CRITICAL: 'Crítica',
  // misc
  INACTIVE: 'Inativo',
  PLANNED: 'Planejado',
  RECEIVABLE: 'A receber',
  PAYABLE: 'A pagar',
  // accounting
  POSTED: 'Contabilizado',
  REVERSED: 'Estornado',
  PROCESSED: 'Processado',
  FAILED: 'Com falha',
  IGNORED: 'Ignorado',
  RETRY: 'Reagendado',
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

const GOOD = new Set(['ACTIVE', 'APPROVED', 'DONE', 'COMPLETED', 'FULFILLED', 'APPLIED', 'RESOLVED', 'IMPLEMENTED', 'IN_PROGRESS', 'ACCEPTED', 'POSTED', 'PROCESSED']);
const BAD = new Set(['CANCELLED', 'OVERDUE', 'BREACHED', 'REJECTED', 'TERMINATED', 'EXPIRED', 'BLOCKED', 'CRITICAL', 'INACTIVE', 'FAILED']);
const WARN = new Set(['DRAFT', 'IN_REVIEW', 'ON_HOLD', 'PLANNING', 'SUBMITTED', 'PENDING', 'SUSPENDED', 'OPEN', 'MITIGATING', 'HIGH', 'REVERSED', 'RETRY']);

export function StatusPill({ status }: { status: string }) {
  const cls = GOOD.has(status) ? 'badge-active' : BAD.has(status) ? 'badge-inactive' : WARN.has(status) ? 'badge-warn' : 'badge-neutral';
  return <span className={cls}>{statusLabel(status)}</span>;
}

/* ───────────── layout helpers ───────────── */

export function InfoCard({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="card-panel p-4 text-sm">
      <div className="text-ink-faint">{label}</div>
      <div className="mt-1 font-medium text-ink">{value}</div>
    </div>
  );
}

export function Section({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">{title}</h2>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="mb-5 flex flex-wrap gap-1 border-b border-line" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={clsx(
            '-mb-px border-b-2 px-3 py-2 text-sm transition',
            value === t.id
              ? 'border-accent font-medium text-accent-strong'
              : 'border-transparent text-ink-muted hover:text-ink',
          )}
        >
          {t.label}
          {t.count !== undefined ? <span className="ml-1.5 text-xs text-ink-faint">({t.count})</span> : null}
        </button>
      ))}
    </div>
  );
}

export function InlineEmpty({ children }: { children: React.ReactNode }) {
  return <div className="card-panel px-4 py-6 text-center text-sm text-ink-muted">{children}</div>;
}

export function ProgressBar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded bg-canvas-overlay" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded bg-accent" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Pagination({
  meta,
  onPage,
}: {
  meta?: { page: number; totalPages: number; total: number };
  onPage: (page: number) => void;
}) {
  if (!meta || meta.totalPages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-between text-xs text-ink-muted">
      <span>
        Página {meta.page} de {meta.totalPages} · {meta.total} registros
      </span>
      <div className="flex gap-2">
        <button className="btn-secondary py-1 text-xs" type="button" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
          Anterior
        </button>
        <button
          className="btn-secondary py-1 text-xs"
          type="button"
          disabled={meta.page >= meta.totalPages}
          onClick={() => onPage(meta.page + 1)}
        >
          Próxima
        </button>
      </div>
    </div>
  );
}

/* ───────────── generic form modal ───────────── */

export type FieldDef = {
  name: string;
  label: string;
  type?: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'checkbox' | 'email';
  required?: boolean;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: string;
  defaultValue?: string;
  hint?: string;
  /** Occupy the full row in the 2-column grid. */
  full?: boolean;
  maxLength?: number;
  pattern?: RegExp;
  patternMessage?: string;
};

export type FormValues = Record<string, string>;

function validate(fields: FieldDef[], values: FormValues): string | null {
  for (const f of fields) {
    const v = (values[f.name] ?? '').trim();
    if (f.required && f.type !== 'checkbox' && !v) return `Informe: ${f.label}.`;
    if (!v) continue;
    if (f.type === 'number') {
      const n = Number(v.replace(',', '.'));
      if (Number.isNaN(n)) return `${f.label}: valor numérico inválido.`;
      if (f.min !== undefined && n < f.min) return `${f.label}: mínimo ${f.min}.`;
      if (f.max !== undefined && n > f.max) return `${f.label}: máximo ${f.max}.`;
    }
    if (f.pattern && !f.pattern.test(v)) return f.patternMessage || `${f.label}: formato inválido.`;
  }
  return null;
}

function FormBody({
  fields,
  idPrefix,
  submitLabel,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  fields: FieldDef[];
  idPrefix: string;
  submitLabel: string;
  pending?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (values: FormValues) => void;
}) {
  const [values, setValues] = useState<FormValues>(() =>
    Object.fromEntries(fields.map((f) => [f.name, f.defaultValue ?? ''])),
  );
  const [localError, setLocalError] = useState<string | null>(null);

  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const msg = validate(fields, values);
        setLocalError(msg);
        if (msg) return;
        onSubmit(values);
      }}
    >
      <ErrorBanner message={localError || error} />
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => {
          const id = `${idPrefix}-${f.name}`;
          const common = {
            id,
            value: values[f.name] ?? '',
            onChange: (
              e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
            ) => setValues((prev) => ({ ...prev, [f.name]: e.target.value })),
          };
          const span = f.full || f.type === 'textarea' ? 'sm:col-span-2' : '';
          if (f.type === 'checkbox') {
            return (
              <div key={f.name} className={clsx('flex items-center gap-2', span)}>
                <input
                  id={id}
                  type="checkbox"
                  checked={values[f.name] === 'true'}
                  onChange={(e) => setValues((prev) => ({ ...prev, [f.name]: e.target.checked ? 'true' : '' }))}
                />
                <label className="text-sm text-ink" htmlFor={id}>
                  {f.label}
                </label>
              </div>
            );
          }
          return (
            <div key={f.name} className={span}>
              <label className="label" htmlFor={id}>
                {f.label}
                {f.required ? ' *' : ''}
              </label>
              {f.type === 'textarea' ? (
                <textarea className="input min-h-[4.5rem]" placeholder={f.placeholder} maxLength={f.maxLength} {...common} />
              ) : f.type === 'select' ? (
                <Select
                  id={id}
                  name={f.name}
                  ariaLabel={f.label}
                  value={values[f.name] ?? ''}
                  onChange={(val) => setValues((prev) => ({ ...prev, [f.name]: val }))}
                  placeholder={f.required ? 'Selecione...' : '—'}
                  options={[
                    ...(!f.required || !f.defaultValue
                      ? [{ value: '', label: f.required ? 'Selecione...' : '—' }]
                      : []),
                    ...(f.options || []).map((o) => ({ value: o.value, label: o.label })),
                  ]}
                />
              ) : (
                <input
                  className="input"
                  type={f.type === 'number' ? 'number' : f.type || 'text'}
                  placeholder={f.placeholder}
                  min={f.min}
                  max={f.max}
                  step={f.step ?? (f.type === 'number' ? 'any' : undefined)}
                  maxLength={f.maxLength}
                  {...common}
                />
              )}
              {f.hint ? <p className="mt-1 text-xs text-ink-faint">{f.hint}</p> : null}
            </div>
          );
        })}
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button className="btn-secondary" type="button" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn-primary" type="submit" disabled={pending}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

export function FormModal({
  open,
  title,
  idPrefix,
  fields,
  submitLabel = 'Salvar',
  pending,
  error,
  size = 'lg',
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  idPrefix: string;
  fields: FieldDef[];
  submitLabel?: string;
  pending?: boolean;
  error?: string | null;
  size?: 'md' | 'lg' | 'xl';
  onClose: () => void;
  onSubmit: (values: FormValues) => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onClose} size={size}>
      <FormBody
        fields={fields}
        idPrefix={idPrefix}
        submitLabel={submitLabel}
        pending={pending}
        error={error}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    </Modal>
  );
}

/* ───────────── confirm modal (critical actions) ───────────── */

function ConfirmBody({
  message,
  confirmLabel,
  danger,
  reasonLabel,
  reasonRequired,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  message: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  reasonLabel?: string;
  reasonRequired?: boolean;
  pending?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <ErrorBanner message={localError || error} />
      <p className="text-sm leading-relaxed text-ink-muted">{message}</p>
      {reasonLabel ? (
        <div>
          <label className="label" htmlFor="confirm-reason">
            {reasonLabel}
            {reasonRequired ? ' *' : ''}
          </label>
          <textarea id="confirm-reason" className="input min-h-[4rem]" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      ) : null}
      <div className="flex justify-end gap-2 pt-2">
        <button className="btn-secondary" type="button" onClick={onClose}>
          Cancelar
        </button>
        <button
          className={danger ? 'btn-danger' : 'btn-primary'}
          type="button"
          disabled={pending}
          onClick={() => {
            if (reasonRequired && !reason.trim()) {
              setLocalError(`Informe: ${reasonLabel}.`);
              return;
            }
            setLocalError(null);
            onConfirm(reason.trim());
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirmar',
  danger,
  reasonLabel,
  reasonRequired,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  reasonLabel?: string;
  reasonRequired?: boolean;
  pending?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onClose} size="md">
      <ConfirmBody
        message={message}
        confirmLabel={confirmLabel}
        danger={danger}
        reasonLabel={reasonLabel}
        reasonRequired={reasonRequired}
        pending={pending}
        error={error}
        onClose={onClose}
        onConfirm={onConfirm}
      />
    </Modal>
  );
}
