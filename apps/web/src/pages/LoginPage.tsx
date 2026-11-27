import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Navigate } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { ErrorBanner } from '../components/ui';

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

type Form = z.infer<typeof schema>;

export function LoginPage() {
  const { login, session, loading } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { email: 'admin@core.local', password: 'CoreAdmin!2024' },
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
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="card-panel w-full max-w-md p-8">
        <div className="mb-8">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-md bg-accent font-display text-lg font-bold text-white">
            C
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">CORE</h1>
          <p className="mt-2 text-sm text-ink-muted">
            Acesse o console administrativo do ERP.
          </p>
        </div>
        <ErrorBanner message={error} />
        <form className="space-y-4" onSubmit={onSubmit}>
          <div>
            <label className="label" htmlFor="email">
              E-mail
            </label>
            <input id="email" className="input" type="email" autoComplete="username" {...register('email')} />
          </div>
          <div>
            <label className="label" htmlFor="password">
              Senha
            </label>
            <input
              id="password"
              className="input"
              type="password"
              autoComplete="current-password"
              {...register('password')}
            />
          </div>
          <button className="btn-primary w-full" disabled={isSubmitting} type="submit">
            {isSubmitting ? 'Entrando...' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  );
}
