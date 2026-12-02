import type { CompanyOption } from './accounting-types';

export function CompanySelector({
  companies,
  companyId,
  onChange,
}: {
  companies: CompanyOption[];
  companyId: string;
  onChange: (id: string) => void;
}) {
  if (companies.length <= 1) return null;
  return (
    <select
      className="input max-w-[16rem] py-1.5 text-xs"
      value={companyId}
      onChange={(e) => onChange(e.target.value)}
      aria-label="Selecionar empresa contábil"
    >
      {companies.map((c) => (
        <option key={c.id} value={c.id}>
          {c.tradeName || c.legalName}
        </option>
      ))}
    </select>
  );
}
