import { Check, ChevronDown, Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { ThemeMode, useTheme } from '../lib/theme';

const OPTIONS: Array<{ value: ThemeMode; label: string; icon: typeof Sun; hint: string }> = [
  { value: 'light', label: 'Claro', icon: Sun, hint: 'Superfícies claras e alto contraste' },
  { value: 'dark', label: 'Escuro', icon: Moon, hint: 'Modo noturno de baixo brilho' },
  { value: 'system', label: 'Sistema', icon: Monitor, hint: 'Segue preferência do dispositivo' },
];

export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const { mode, resolvedTheme, setMode } = useTheme();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number }>({ top: 52, right: 16 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const current = OPTIONS.find((o) => o.value === mode) || OPTIONS[2];
  const ActiveIcon = mode === 'system' ? (resolvedTheme === 'dark' ? Moon : Sun) : current.icon;

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setCoords({
      top: Math.round(rect.bottom + 6),
      right: Math.max(8, Math.round(window.innerWidth - rect.right)),
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="theme-switcher"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Tema da interface: ${current.label}`}
        title={`Tema: ${current.label}`}
        onClick={() => setOpen((prev) => !prev)}
        className={clsx(
          'inline-flex h-[2.125rem] shrink-0 items-center gap-1.5 rounded-md border border-line-strong bg-canvas-raised px-2.5 text-xs font-medium text-ink shadow-sm transition-colors hover:border-accent/40 hover:bg-canvas-overlay focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
          compact && 'px-2',
        )}
      >
        <ActiveIcon size={14} className="shrink-0 text-accent" aria-hidden />
        {!compact ? <span className="hidden sm:inline">{current.label}</span> : null}
        <ChevronDown
          size={12}
          className={clsx('shrink-0 text-ink-faint transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>

      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              aria-label="Selecionar tema da interface"
              style={{ top: `${coords.top}px`, right: `${coords.right}px` }}
              className="fixed z-[90] w-56 rounded-lg border border-line-strong bg-canvas-raised p-1.5 shadow-dropdown"
            >
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                Aparência
              </div>
              {OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const selected = mode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    data-theme-option={opt.value}
                    onClick={() => {
                      setMode(opt.value);
                      setOpen(false);
                    }}
                    className={clsx(
                      'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors',
                      selected
                        ? 'bg-accent-soft text-accent font-semibold'
                        : 'text-ink hover:bg-canvas-overlay',
                    )}
                  >
                    <Icon size={15} className="shrink-0" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{opt.label}</div>
                      <div className="truncate text-[10px] font-normal text-ink-faint">
                        {opt.hint}
                      </div>
                    </div>
                    {selected ? <Check size={14} className="shrink-0" aria-hidden /> : null}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
