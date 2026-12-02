import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ThemeMode, useTheme } from '../lib/theme';
import { Select } from '../components/Select';
import { ErrorBanner, LoadingBlock, PageHeader } from '../components/ui';
import { Monitor, Moon, Sun } from 'lucide-react';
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
  const { mode, setMode } = useTheme();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const { register, handleSubmit, reset, watch, setValue } = useForm<Form>({
    defaultValues: {
      timezone: 'America/Sao_Paulo',
      locale: 'pt-BR',
      currency: 'BRL',
      dateFormat: 'dd/MM/yyyy',
      theme: mode,
    },
  });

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
      dateFormat: String(localeSetting?.value?.dateFormat || data.defaults.dateFormat),
      theme: mode,
    });
  }, [data, reset, mode]);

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
    onSuccess: async (_res, values) => {
      if (values.theme === 'light' || values.theme === 'dark' || values.theme === 'system') {
        setMode(values.theme as ThemeMode);
      }
      setSavedMsg('Configurações salvas e aplicadas.');
      await qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const currentTheme = watch('theme') || mode;

  return (
    <div>
      <PageHeader
        eyebrow="Sistema"
        title="Configurações"
        description="Preferências regionais da organização e aparência local da interface."
      />
      {isLoading ? <LoadingBlock /> : null}
      <ErrorBanner message={error} />
      {savedMsg ? (
        <div className="mb-4 rounded-lg border border-success/30 bg-canvas-raised px-4 py-2.5 text-sm text-success">
          {savedMsg}
        </div>
      ) : null}
      <form
        className="card-panel max-w-xl space-y-4 p-5"
        onSubmit={handleSubmit((values) => {
          setError(null);
          setSavedMsg(null);
          save.mutate(values);
        })}
      >
        <div>
          <label className="label" htmlFor="st-timezone">Timezone</label>
          <input id="st-timezone" className="input" {...register('timezone')} disabled={!hasPermission('settings.manage')} />
        </div>
        <div>
          <label className="label" htmlFor="st-locale">Locale</label>
          <input id="st-locale" className="input" {...register('locale')} disabled={!hasPermission('settings.manage')} />
        </div>
        <div>
          <label className="label" htmlFor="st-currency">Moeda</label>
          <input id="st-currency" className="input" {...register('currency')} disabled={!hasPermission('settings.manage')} />
        </div>
        <div>
          <label className="label" htmlFor="st-datefmt">Formato de data</label>
          <input id="st-datefmt" className="input" {...register('dateFormat')} disabled={!hasPermission('settings.manage')} />
        </div>
        <div>
          <label className="label" htmlFor="st-theme">Tema de interface (preferência do navegador)</label>
          <Select
            id="st-theme"
            ariaLabel="Tema de interface"
            value={currentTheme}
            onChange={(val) => {
              setValue('theme', val);
              if (val === 'light' || val === 'dark' || val === 'system') {
                setMode(val);
              }
            }}
            options={[
              {
                value: 'system',
                label: 'Sistema',
                hint: 'Acompanha preferência Claro/Escuro do dispositivo',
                icon: <Monitor size={15} />,
              },
              {
                value: 'light',
                label: 'Claro',
                hint: 'Superfícies claras para ambientes iluminados',
                icon: <Sun size={15} />,
              },
              {
                value: 'dark',
                label: 'Escuro',
                hint: 'Superfícies escuras de baixo contraste visual',
                icon: <Moon size={15} />,
              },
            ]}
          />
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
