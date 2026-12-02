import clsx from 'clsx';
import { Loader2, X } from 'lucide-react';
import { createPortal } from 'react-dom';

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-line/70 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow ? (
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{eyebrow}</p>
        ) : null}
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  emphasis,
}: {
  label: string;
  value: React.ReactNode;
  sub?: string;
  emphasis?: boolean;
}) {
  return (
    <div className={clsx('kpi-card', emphasis && 'border-accent/35 bg-accent-soft/35')}>
      <div className="kpi-card-label">{label}</div>
      <div className={clsx('kpi-card-value', emphasis && 'text-accent')}>{value}</div>
      {sub ? <p className="mt-1 text-xs text-ink-muted">{sub}</p> : null}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  icon,
}: {
  title: string;
  hint?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="card-panel flex flex-col items-center px-6 py-14 text-center">
      {icon ? <div className="mb-3 text-ink-faint">{icon}</div> : null}
      <p className="text-sm font-medium text-ink">{title}</p>
      {hint ? <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-muted">{hint}</p> : null}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  const cls =
    normalized === 'ACTIVE' || normalized === 'APPROVED'
      ? 'badge-active'
      : normalized === 'INACTIVE' || normalized === 'CANCELLED'
        ? 'badge-inactive'
        : normalized === 'DRAFT' || normalized === 'PENDING_APPROVAL'
          ? 'badge-warn'
          : 'badge-neutral';
  const label =
    status === 'ACTIVE'
      ? 'Ativo'
      : status === 'INACTIVE'
        ? 'Inativo'
        : status === 'DRAFT'
          ? 'Rascunho'
          : status === 'PENDING_APPROVAL'
            ? 'Aguardando aprovação'
            : status;
  return <span className={cls}>{label}</span>;
}

export function ErrorBanner({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div
      className="mb-4 rounded-lg border border-danger/35 bg-danger/10 px-4 py-3 text-sm text-danger"
      role="alert"
    >
      {message}
    </div>
  );
}

export function LoadingBlock({ label = 'Carregando...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-14 text-sm text-ink-muted">
      <Loader2 className="h-5 w-5 animate-spin text-accent" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function Modal({
  open,
  title,
  children,
  onClose,
  size = 'md',
}: {
  open: boolean;
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  size?: 'md' | 'lg' | 'xl';
}) {
  if (!open) return null;
  const width = size === 'xl' ? 'max-w-4xl' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg';
  const node = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-[2px]"
      style={{ backgroundColor: 'var(--color-backdrop)' }}
    >
      <ModalBackdrop onClose={onClose} />
      <div
        className={clsx('card-panel relative z-10 w-full p-5 shadow-panel max-h-[90vh] overflow-y-auto', width)}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="modal-title" className="text-lg font-semibold text-ink">
            {title}
          </h2>
          <button className="btn-ghost px-2 py-1" onClick={onClose} type="button" aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}

function ModalBackdrop({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      className="absolute inset-0 z-0 cursor-default"
      aria-label="Fechar modal"
      onClick={onClose}
    />
  );
}