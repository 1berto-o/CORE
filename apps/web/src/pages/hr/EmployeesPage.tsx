import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PageHeader } from '../../components/ui';
import { FormModal, fmtDate, optStr, Pagination, type FieldDef, type FormValues } from '../../components/module-ui';
import {
  CPF_PATTERN,
  CURRENCY_PATTERN,
  FilterSelect,
  HrStatus,
  HrTable,
  numOrUndef,
  QueryState,
  SearchFilter,
  useCompanyField,
  usePick,
} from './hr-ui';
import {
  EMPLOYMENT_STATUS_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  enumLabel,
  labelOptions,
  type Employee,
  type Paginated,
} from './hr-types';

/** Form fields shared by the create (list page) and edit (detail page) dialogs. */
export function useEmployeeFields(open: boolean, mode: 'create' | 'edit', employee?: Employee | null): FieldDef[] {
  const { hasPermission } = useAuth();
  const canComp = hasPermission('hr.employees.compensation.read');
  const departments = usePick('departments', open);
  const jobRoles = usePick('jobRoles', open);
  const positions = usePick('positions', open);
  const schedules = usePick('schedules', open);
  const managers = usePick('employees', open);
  const company = useCompanyField(open && mode === 'create');
  const e = employee;

  const fields: FieldDef[] = [
    ...(mode === 'create' ? company : []),
    { name: 'fullName', label: 'Nome completo', required: true, maxLength: 200, defaultValue: e?.fullName ?? '' },
    { name: 'preferredName', label: 'Nome social / preferido', maxLength: 200, defaultValue: e?.preferredName ?? '' },
    { name: 'email', label: 'E-mail', type: 'email', maxLength: 200, defaultValue: e?.email ?? '' },
    { name: 'phone', label: 'Telefone', maxLength: 40, defaultValue: e?.phone ?? '' },
    { name: 'mobile', label: 'Celular', maxLength: 40, defaultValue: e?.mobile ?? '' },
    { name: 'birthDate', label: 'Data de nascimento', type: 'date', defaultValue: e?.birthDate?.slice(0, 10) ?? '' },
    {
      name: 'documentCpf',
      label: 'CPF',
      placeholder: '000.000.000-00',
      defaultValue: e?.documentCpf ?? '',
      pattern: CPF_PATTERN,
      patternMessage: 'CPF: informe 11 dígitos (com ou sem pontuação).',
    },
    {
      name: 'employmentType',
      label: 'Tipo de vínculo',
      type: 'select',
      required: true,
      defaultValue: e?.employmentType ?? 'CLT',
      options: labelOptions(EMPLOYMENT_TYPE_LABELS),
    },
    { name: 'departmentId', label: 'Departamento', type: 'select', options: departments.options, defaultValue: e?.departmentId ?? '' },
    { name: 'jobRoleId', label: 'Cargo', type: 'select', options: jobRoles.options, defaultValue: e?.jobRoleId ?? '' },
    { name: 'positionId', label: 'Posição', type: 'select', options: positions.options, defaultValue: e?.positionId ?? '' },
    {
      name: 'managerId',
      label: 'Gestor',
      type: 'select',
      options: managers.options.filter((o) => o.value !== e?.id),
      defaultValue: e?.managerId ?? '',
    },
    { name: 'workScheduleId', label: 'Jornada', type: 'select', options: schedules.options, defaultValue: e?.workScheduleId ?? '' },
  ];
  if (canComp) {
    fields.push(
      {
        name: 'baseSalary',
        label: 'Salário base',
        type: 'number',
        min: 0,
        defaultValue: e?.baseSalary !== undefined && e?.baseSalary !== null ? String(e.baseSalary) : '',
      },
      {
        name: 'currency',
        label: 'Moeda',
        maxLength: 3,
        defaultValue: e?.currency ?? 'BRL',
        pattern: CURRENCY_PATTERN,
        patternMessage: 'Moeda: use 3 letras (ex.: BRL).',
      },
    );
  }
  fields.push({ name: 'notes', label: 'Observações', type: 'textarea', defaultValue: e?.notes ?? '' });
  return fields;
}

export function EmployeesPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canCreate = hasPermission('hr.employees.create');
  const canComp = hasPermission('hr.employees.compensation.read');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [departmentId, setDepartmentId] = useState('');

  const departments = usePick('departments');
  const fields = useEmployeeFields(open, 'create');

  const q = useQuery({
    queryKey: ['hr-employees', { page, search, status, type, departmentId }],
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (search.trim()) qs.set('search', search.trim());
      if (status) qs.set('status', status);
      if (type) qs.set('employmentType', type);
      if (departmentId) qs.set('departmentId', departmentId);
      return api<Paginated<Employee>>(`/hr/employees?${qs.toString()}`);
    },
  });

  const create = useMutation({
    mutationFn: (v: FormValues) =>
      api<Employee>('/hr/employees', {
        method: 'POST',
        body: {
          companyId: optStr(v.companyId),
          fullName: v.fullName.trim(),
          preferredName: optStr(v.preferredName),
          email: optStr(v.email),
          phone: optStr(v.phone),
          mobile: optStr(v.mobile),
          birthDate: optStr(v.birthDate),
          documentCpf: optStr(v.documentCpf),
          employmentType: v.employmentType || undefined,
          departmentId: optStr(v.departmentId),
          jobRoleId: optStr(v.jobRoleId),
          positionId: optStr(v.positionId),
          managerId: optStr(v.managerId),
          workScheduleId: optStr(v.workScheduleId),
          baseSalary: canComp ? numOrUndef(v.baseSalary) : undefined,
          currency: canComp ? optStr(v.currency)?.toUpperCase() : undefined,
          notes: optStr(v.notes),
        },
      }),
    onSuccess: async (emp) => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['hr-employees'] });
      await qc.invalidateQueries({ queryKey: ['hr-dashboard'] });
      await qc.invalidateQueries({ queryKey: ['hr-pick'] });
      if (emp?.id) navigate(`/hr/employees/${emp.id}`);
    },
    onError: (e: Error) => setError(e.message),
  });

  const rows = q.data?.data ?? [];

  return (
    <div>
      <PageHeader
        eyebrow="Recursos Humanos"
        title="Colaboradores"
        description="Cadastro de colaboradores, vínculos e estrutura organizacional."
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
              Novo colaborador
            </button>
          ) : null
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SearchFilter
          id="emp-f-q"
          value={search}
          placeholder="Nome, número ou e-mail"
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
        />
        <FilterSelect
          id="emp-f-status"
          label="Situação"
          value={status}
          options={labelOptions(EMPLOYMENT_STATUS_LABELS)}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        />
        <FilterSelect
          id="emp-f-type"
          label="Vínculo"
          value={type}
          options={labelOptions(EMPLOYMENT_TYPE_LABELS)}
          onChange={(v) => {
            setType(v);
            setPage(1);
          }}
        />
        <FilterSelect
          id="emp-f-dept"
          label="Departamento"
          value={departmentId}
          options={departments.options}
          onChange={(v) => {
            setDepartmentId(v);
            setPage(1);
          }}
        />
      </div>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        empty={!rows.length}
        emptyTitle="Nenhum colaborador encontrado"
        emptyHint={canCreate ? 'Cadastre o primeiro colaborador ou ajuste os filtros.' : 'Ajuste os filtros para ampliar a busca.'}
      />
      {rows.length ? (
        <>
          <HrTable heads={['Número', 'Nome', 'Departamento', 'Cargo', 'Gestor', 'Vínculo', 'Situação', 'Admissão']}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="font-mono text-xs">{r.number}</td>
                <td>
                  <Link className="text-accent hover:underline" to={`/hr/employees/${r.id}`}>
                    {r.fullName}
                  </Link>
                </td>
                <td>{r.department?.name ?? '—'}</td>
                <td>{r.jobRole?.name ?? '—'}</td>
                <td>{r.manager?.fullName ?? '—'}</td>
                <td>{enumLabel(EMPLOYMENT_TYPE_LABELS, r.employmentType)}</td>
                <td>
                  <HrStatus status={r.employmentStatus} />
                </td>
                <td>{fmtDate(r.hiredAt)}</td>
              </tr>
            ))}
          </HrTable>
          <Pagination meta={q.data?.meta} onPage={setPage} />
        </>
      ) : null}

      <FormModal
        open={open}
        title="Novo colaborador"
        idPrefix="emp"
        size="xl"
        submitLabel="Criar colaborador"
        pending={create.isPending}
        error={error}
        onClose={() => setOpen(false)}
        onSubmit={(v) => {
          setError(null);
          create.mutate(v);
        }}
        fields={fields}
      />
    </div>
  );
}
