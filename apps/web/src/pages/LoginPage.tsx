import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Navigate } from 'react-router-dom';
import { useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { getBrandAssetSrc, useTheme } from '../lib/theme';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { ErrorBanner } from '../components/ui';

const schema = z.object({
  email: z.string().email('Informe um e-mail válido'),
  password: z.string().min(8, 'Mínimo de 8 caracteres'),
});

type Form = z.infer<typeof schema>;

export function LoginPage() {
  const { login, session, loading } = useAuth();
  const { resolvedTheme } = useTheme();
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { isSubmitting, errors },
  } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  if (!loading && session) return <Navigate to="/" replace />;

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      await login(values.email, values.password);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha no login');
    }
  });

  return (
    <div className="relative flex min-h-screen flex-col bg-canvas lg:flex-row">
      <div className="absolute right-4 top-4 z-20">
        <ThemeSwitcher />
      </div>
      <div className="relative flex min-h-[12rem] flex-1 items-center justify-center overflow-hidden border-b border-line bg-canvas-raised p-8 lg:min-h-screen lg:max-w-[52%] lg:border-b-0 lg:border-r">
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(600px 400px at 30% 40%, rgba(47, 111, 237, 0.2), transparent 60%)',
          }}
        />
        <div className="relative z-10 flex max-w-md flex-col items-center text-center lg:items-start lg:text-left">
          <img
            src={getBrandAssetSrc('lockup-vertical', resolvedTheme)}
            alt="CORE ERP"
            className="mb-6 hidden h-auto max-h-[min(36vh,17rem)] w-auto max-w-[240px] object-contain object-center lg:block lg:object-left"
          />
          <img
            src={getBrandAssetSrc('lockup-horizontal', resolvedTheme)}
            alt="CORE ERP"
            className="mb-4 block h-auto max-h-16 w-auto max-w-[230px] object-contain lg:hidden"
          />
          <h2 className="font-display text-xl font-semibold text-ink lg:text-2xl">Plataforma empresarial CORE</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            Gestão integrada de operações, estoque, finanças e produção em um único console.
          </p>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center px-4 py-10 lg:px-12">
        <div className="w-full max-w-md">
          <CardPanel>
            <div className="mb-8">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Acesso seguro</p>
              <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">Entrar no CORE</h1>
              <p className="mt-2 text-sm text-ink-muted">Use suas credenciais corporativas para continuar.</p>
            </div>
            <ErrorBanner message={error} />
            <form className="space-y-5" onSubmit={onSubmit} noValidate>
              <div>
                <label className="label" htmlFor="email">
                  E-mail
                </label>
                <input
                  id="email"
                  className="input"
                  type="email"
                  autoComplete="username"
                  placeholder="voce@empresa.com"
                  {...register('email')}
                />
                {errors.email ? (
                  <p className="mt-1 text-xs text-danger">{errors.email.message}</p>
                ) : null}
              </div>
              <div>
                <label className="label" htmlFor="password">
                  Senha
                </label>
                <div className="relative">
                  <input
                    id="password"
                    className="input pr-10"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    {...register('password')}
                  />
                  <button
                    type="button"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-ink-faint hover:text-ink"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ocultar caracteres' : 'Mostrar caracteres'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {errors.password ? (
                  <p className="mt-1 text-xs text-danger">{errors.password.message}</p>
                ) : null}
              </div>
              <button className="btn-primary w-full py-2.5" disabled={isSubmitting} type="submit">
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    Entrando...
                  </>
                ) : (
                  'Entrar'
                )}
              </button>
            </form>
          </CardPanel>
        </div>
      </div>
    </div>
  );
}

function CardPanel({ children }: { children: React.ReactNode }) {
  return <div className="card-panel p-8">{children}</div>;
}