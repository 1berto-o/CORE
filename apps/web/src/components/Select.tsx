import { Check, ChevronDown, Loader2, Search } from 'lucide-react';
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Controller,
  type Control,
  type FieldValues,
  type Path,
  type RegisterOptions,
} from 'react-hook-form';
import clsx from 'clsx';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SelectProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  loading?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  ariaLabel?: string;
  className?: string;
  menuClassName?: string;
  size?: 'sm' | 'md';
  invalid?: boolean;
}

export function Select({
  id,
  name,
  value,
  onChange,
  onBlur,
  options,
  placeholder = 'Selecione...',
  disabled = false,
  loading = false,
  searchable,
  searchPlaceholder = 'Filtrar opções...',
  ariaLabel,
  className,
  menuClassName,
  size = 'md',
  invalid = false,
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    openUp: boolean;
  }>({ top: 0, left: 0, width: 240, openUp: false });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();

  const isDisabled = disabled || loading;
  const isSearchable = searchable ?? options.length >= 10;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.hint && opt.hint.toLowerCase().includes(q)),
    );
  }, [options, search]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const estimatedMenuHeight = Math.min(300, filtered.length * 38 + (isSearchable ? 48 : 16));
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const openUp = spaceBelow < estimatedMenuHeight && rect.top > spaceBelow;
      const maxWidth = Math.min(460, window.innerWidth - 16);
      const width = Math.min(maxWidth, Math.max(rect.width, 200));
      const left = Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - width - 8),
      );
      setPos(
        openUp
          ? {
              bottom: Math.max(8, window.innerHeight - rect.top + 4),
              left,
              width,
              openUp: true,
            }
          : {
              top: Math.max(8, rect.bottom + 4),
              left,
              width,
              openUp: false,
            },
      );
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, filtered.length, isSearchable]);

  useEffect(() => {
    if (!open) {
      setSearch('');
      return;
    }
    const idx = filtered.findIndex((o) => o.value === value && !o.disabled);
    const firstEnabled = filtered.findIndex((o) => !o.disabled);
    setActiveIndex(idx >= 0 ? idx : Math.max(0, firstEnabled));
    if (isSearchable) {
      setTimeout(() => searchRef.current?.focus(), 0);
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || listRef.current?.contains(t)) return;
      setOpen(false);
      onBlur?.();
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open, value, isSearchable]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const moveActive = (delta: 1 | -1) => {
    if (filtered.length === 0) return;
    let next = activeIndex;
    for (let step = 0; step < filtered.length; step += 1) {
      next = Math.min(filtered.length - 1, Math.max(0, next + delta));
      if (!filtered[next]?.disabled) {
        setActiveIndex(next);
        return;
      }
      if ((delta === 1 && next === filtered.length - 1) || (delta === -1 && next === 0)) {
        break;
      }
    }
  };

  const handleSelect = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    onBlur?.();
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (isDisabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      onBlur?.();
      triggerRef.current?.focus();
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      onBlur?.();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      const first = filtered.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
    } else if (e.key === 'End') {
      e.preventDefault();
      for (let i = filtered.length - 1; i >= 0; i -= 1) {
        if (!filtered[i]?.disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[activeIndex];
      if (target) handleSelect(target);
    }
  };

  return (
    <div className={clsx('relative', className)} onKeyDown={handleKeyDown}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={isDisabled}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-busy={loading || undefined}
        aria-invalid={invalid || undefined}
        data-value={value}
        title={selectedOption ? selectedOption.label : undefined}
        onClick={() => !isDisabled && setOpen((o) => !o)}
        className={clsx(
          'flex w-full items-center justify-between gap-2 rounded-md border text-left transition-colors duration-150 focus:outline-none',
          size === 'sm' ? 'h-[2.125rem] px-2.5 text-xs' : 'min-h-[2.375rem] px-3 py-1.5 text-sm',
          isDisabled
            ? 'cursor-not-allowed bg-[var(--color-input-disabled)] text-ink-faint opacity-85'
            : 'cursor-pointer bg-[var(--color-input-bg)] text-ink hover:border-ink-faint',
          invalid
            ? 'border-danger'
            : open
              ? 'border-accent shadow-focus'
              : 'border-[var(--color-input-border)]',
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {selectedOption?.icon ? <span className="shrink-0">{selectedOption.icon}</span> : null}
          <span className={clsx('truncate', !selectedOption && 'text-ink-faint')}>
            {loading ? 'Carregando...' : selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        {loading ? (
          <Loader2 size={size === 'sm' ? 13 : 15} className="shrink-0 animate-spin text-ink-faint" aria-hidden />
        ) : (
          <ChevronDown
            size={size === 'sm' ? 14 : 16}
            className={clsx('shrink-0 text-ink-faint transition-transform', open && 'rotate-180')}
            aria-hidden
          />
        )}
      </button>

      {open
        ? createPortal(
            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel || placeholder}
              style={{
                ...(pos.openUp ? { bottom: `${pos.bottom}px` } : { top: `${pos.top}px` }),
                left: `${pos.left}px`,
                width: `${pos.width}px`,
              }}
              className={clsx(
                'fixed z-[90] overflow-hidden rounded-lg border border-line-strong bg-canvas-raised shadow-dropdown',
                menuClassName,
              )}
            >
              {isSearchable ? (
                <div className="border-b border-line p-2">
                  <div className="relative">
                    <Search
                      size={14}
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-faint"
                    />
                    <input
                      ref={searchRef}
                      type="text"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setActiveIndex(0);
                      }}
                      aria-label={searchPlaceholder}
                      placeholder={searchPlaceholder}
                      className="input h-8 min-h-0 pl-8 text-xs"
                    />
                  </div>
                </div>
              ) : null}

              <div className="max-h-60 overflow-y-auto p-1">
                {filtered.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-ink-faint">
                    Nenhuma opção encontrada.
                  </div>
                ) : (
                  filtered.map((opt, idx) => {
                    const selected = opt.value === value;
                    const focused = idx === activeIndex;
                    return (
                      <button
                        key={opt.value === '' ? '__empty__' : `${opt.value}-${idx}`}
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        disabled={opt.disabled}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => handleSelect(opt)}
                        className={clsx(
                          'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors',
                          opt.disabled && 'cursor-not-allowed opacity-45',
                          selected
                            ? 'bg-accent-soft font-medium text-accent'
                            : focused
                              ? 'bg-canvas-overlay text-ink'
                              : 'text-ink hover:bg-canvas-overlay',
                        )}
                      >
                        {opt.icon ? <span className="shrink-0">{opt.icon}</span> : null}
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{opt.label}</div>
                          {opt.hint ? (
                            <div className="truncate text-[11px] font-normal text-ink-faint">
                              {opt.hint}
                            </div>
                          ) : null}
                        </div>
                        {selected ? <Check size={14} className="shrink-0" aria-hidden /> : null}
                      </button>
                    );
                  })
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

export function ControlledSelect<TFieldValues extends FieldValues>({
  control,
  name,
  rules,
  ...props
}: Omit<SelectProps, 'value' | 'onChange' | 'onBlur' | 'name'> & {
  control: Control<TFieldValues>;
  name: Path<TFieldValues>;
  rules?: RegisterOptions<TFieldValues, Path<TFieldValues>>;
}) {
  return (
    <Controller
      control={control}
      name={name}
      rules={rules}
      render={({ field, fieldState }) => (
        <Select
          {...props}
          name={field.name}
          value={field.value === undefined || field.value === null ? '' : String(field.value)}
          onChange={(val) => field.onChange(val)}
          onBlur={field.onBlur}
          invalid={props.invalid ?? Boolean(fieldState.error)}
        />
      )}
    />
  );
}

export function FormSelect<T extends FieldValues>({
  control,
  name,
  rules,
  ...rest
}: Omit<SelectProps, 'value' | 'onChange' | 'onBlur' | 'name'> & {
  control: Control<T>;
  name: Path<T>;
  rules?: RegisterOptions<T, Path<T>>;
}) {
  return (
    <Controller
      control={control}
      name={name}
      rules={rules}
      render={({ field, fieldState }) => (
        <Select
          {...rest}
          name={field.name}
          value={String(field.value ?? '')}
          onChange={(val) => field.onChange(val)}
          onBlur={field.onBlur}
          invalid={Boolean(fieldState.error) || rest.invalid}
        />
      )}
    />
  );
}
