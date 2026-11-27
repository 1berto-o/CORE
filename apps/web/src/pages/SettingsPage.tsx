import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ErrorBanner, LoadingBlock, PageHeader } from '../components/ui';
import { useEffect, useState } from 'react';

type SettingsResponse = {
  defaults: Record<string, string>;
  settings: Array<{ key: string; value: Record<string, unknown>; scope: string }>;
};

type Form = {
  timezone: string;
  locale: string;
  currency: string;
  dateFormat: string;
  theme: string;
};

export function SettingsPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, reset } = useForm<Form>();

  const { data, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: () => api<SettingsResponse>('/settings'),
  });

  useEffect(() => {
    if (!data) return;
    const localeSetting = data.settings.find((s) => s.key === 'locale');
    reset({
      timezone: String(localeSetting?.value?.timezone || data.defaults.timezone),
      locale: String(localeSetting?.value?.locale || data.defaults.locale),
      currency: String(localeSetting?.value?.currency || data.defaults.currency),
      dateFormat: String(data.defaults.dateFormat),
      theme: String(data.defaults.theme),
    });
  }, [data, reset]);

  const save = useMutation({
    mutationFn: (values: Form) =>
      api('/settings', {
        method: 'PUT',
        body: {
          scope: 'organization',
          key: 'locale',
          value: values,
        },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <div>
      <PageHeader
        title="Configurações"
        description="Preferências com escopo explícito (organização / empresa / usuário)."
      />
      {isLoading ? <LoadingBlock /> : null}
      <ErrorBanner message={error} />
      <form
        className="card-panel max-w-xl space-y-4 p-5"
        onSubmit={handleSubmit((values) => {
          setError(null);
          save.mutate(values);
        })}
      >
        <div>
          <label className="label">Timezone</label>
          <input className="input" {...register('timezone')} disabled={!hasPermission('settings.manage')} />
        </div>
        <div>
          <label className="label">Locale</label>
          <input className="input" {...register('locale')} disabled={!hasPermission('settings.manage')} />
        </div>
        <div>
          <label className="label">Moeda</label>
          <input className="input" {...register('currency')} disabled={!hasPermission('settings.manage')} />
        </div>
        <div>
          <label className="label">Formato de data</label>
          <input className="input" {...register('dateFormat')} disabled={!hasPermission('settings.manage')} />
        </div>
        <div>
          <label className="label">Tema de interface</label>
          <select className="input" {...register('theme')} disabled={!hasPermission('settings.manage')}>
            <option value="dark">Escuro</option>
            <option value="light">Claro</option>
          </select>
        </div>
        {hasPermission('settings.manage') ? (
          <button className="btn-primary" disabled={save.isPending} type="submit">
            {save.isPending ? 'Salvando...' : 'Salvar configurações'}
          </button>
        ) : null}
      </form>
    </div>
  );
}
