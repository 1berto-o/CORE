import { Select } from '../../components/Select';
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
    <Select
      ariaLabel="Empresa fiscal"
      className="w-56 sm:w-64"
      size="sm"
      searchable={companies.length > 6}
      value={companyId}
      onChange={onChange}
      options={companies.map((c) => ({
        value: c.id,
        label: c.tradeName || c.legalName,
      }))}
    />
  );
}
