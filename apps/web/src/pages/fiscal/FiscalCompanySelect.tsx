import type { CompanyOption } from './fiscal-types';

export function FiscalCompanySelect({
  companies,
  companyId,
  onChange,
}: {
  companies: CompanyOption[];
  companyId: string;
  onChange: (id: string) => void;
}) {
  if (companies.length === 0) return null;
  return (
    <select
      className="input w-auto min-w-[12rem] py-1.5 text-sm"
      value={companyId}
      onChange={(e) => onChange(e.target.value)}
      aria-label="Empresa fiscal"
    >
      {companies.map((c) => (
        <option key={c.id} value={c.id}>
          {c.tradeName || c.legalName}
        </option>
      ))}
    </select>
  );
}
