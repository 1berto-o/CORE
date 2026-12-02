import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { fmtDate } from '../../components/module-ui';
import { FiscalCompanySelect } from './FiscalCompanySelect';
import {
  REFORM_MODE_LABELS,
  REGIME_LABELS,
  useFiscalCompany,
} from './fiscal-types';

type Tab = 'company' | 'catalog' | 'tables';

interface CompanyFiscalProfileData {
  id: string;
  legalName: string;
  tradeName?: string | null;
  document: string;
  state?: string | null;
  fiscalProfile: {
    id: string;
    taxRegime: string;
    crt: number;
    cnaeCode?: string | null;
    stateRegistration?: string | null;
    municipalRegistration?: string | null;
    uf: string;
    municipalityCode?: string | null;
    municipalityName?: string | null;
    nfeSeries: string;
    nfceSeries: string;
    nfseSeries: string;
    environment: string;
    taxReformMode: string;
    taxAuthorityPartnerId?: string | null;
    notes?: string | null;
  } | null;
}

interface CatalogFiscalRow {
  id: string;
  code: string;
  name: string;
  type: 'PRODUCT' | 'SERVICE';
  fiscalProfile: {
    ncm?: string | null;
    cest?: string | null;
    originCode: string;
    defaultCfopInternal?: string | null;
    defaultCfopInterstate?: string | null;
    cstIcms?: string | null;
    csosn?: string | null;
    serviceCode?: string | null;
    taxClassificationCode?: string | null;
    isSubjectToSt: boolean;
    isExempt: boolean;
  } | null;
}

const TABLE_TYPES = ['NCM', 'CEST', 'CFOP', 'CST', 'CSOSN', 'ORIGIN', 'SERVICE_LC116', 'REFORM_CLASS_TRIB'] as const;

export function FiscalRegistersPage() {
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { companies, companyId, setCompanyId } = useFiscalCompany();
  const [tab, setTab] = useState<Tab>('company');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Company profile form state
  const profileQ = useQuery({
    queryKey: ['fiscal-company-profile', companyId],
    queryFn: () => api<CompanyFiscalProfileData>(`/fiscal/company-profile?companyId=${companyId}`),
    enabled: Boolean(companyId) && tab === 'company',
  });

  const suppliersQ = useQuery({
    queryKey: ['fiscal-tax-partners'],
    queryFn: () => api<{ data: Array<{ id: string; legalName: string; document: string }> }>('/partners?isSupplier=true&pageSize=100'),
    enabled: tab === 'company' && hasPermission('suppliers.read'),
  });

  const [taxRegime, setTaxRegime] = useState('LUCRO_REAL');
  const [uf, setUf] = useState('SP');
  const [municipalityCode, setMunicipalityCode] = useState('');
  const [municipalityName, setMunicipalityName] = useState('');
  const [cnaeCode, setCnaeCode] = useState('');
  const [stateRegistration, setStateRegistration] = useState('');
  const [municipalRegistration, setMunicipalRegistration] = useState('');
  const [taxReformMode, setTaxReformMode] = useState('TRANSITION_COEXISTENCE');
  const [environment, setEnvironment] = useState('HOMOLOGATION');
  const [taxAuthorityPartnerId, setTaxAuthorityPartnerId] = useState('');
  const [loadedCompany, setLoadedCompany] = useState('');

  if (profileQ.data && profileQ.data.id !== loadedCompany) {
    const fp = profileQ.data.fiscalProfile;
    setLoadedCompany(profileQ.data.id);
    setTaxRegime(fp?.taxRegime || 'LUCRO_REAL');
    setUf(fp?.uf || profileQ.data.state || 'SP');
    setMunicipalityCode(fp?.municipalityCode || '');
    setMunicipalityName(fp?.municipalityName || '');
    setCnaeCode(fp?.cnaeCode || '');
    setStateRegistration(fp?.stateRegistration || '');
    setMunicipalRegistration(fp?.municipalRegistration || '');
    setTaxReformMode(fp?.taxReformMode || 'TRANSITION_COEXISTENCE');
    setEnvironment(fp?.environment || 'HOMOLOGATION');
    setTaxAuthorityPartnerId(fp?.taxAuthorityPartnerId || '');
  }

  const saveCompanyMut = useMutation({
    mutationFn: () =>
      api('/fiscal/company-profile', {
        method: 'PUT',
        body: {
          companyId,
          taxRegime,
          uf: uf.trim().toUpperCase(),
          municipalityCode: municipalityCode.trim() || undefined,
          municipalityName: municipalityName.trim() || undefined,
          cnaeCode: cnaeCode.trim() || undefined,
          stateRegistration: stateRegistration.trim() || undefined,
          municipalRegistration: municipalRegistration.trim() || undefined,
          taxReformMode,
          environment,
          taxAuthorityPartnerId: taxAuthorityPartnerId || undefined,
        },
      }),
    onSuccess: () => {
      setErrMsg(null);
      setMsg('Perfil fiscal da empresa salvo com sucesso.');
      void qc.invalidateQueries({ queryKey: ['fiscal-company-profile', companyId] });
      void qc.invalidateQueries({ queryKey: ['fiscal-dashboard', companyId] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  // Catalog fiscal profiles
  const [catSearch, setCatSearch] = useState('');
  const [editingCat, setEditingCat] = useState<CatalogFiscalRow | null>(null);
  const [catForm, setCatForm] = useState({
    ncm: '',
    cest: '',
    originCode: '0',
    defaultCfopInternal: '5102',
    defaultCfopInterstate: '6102',
    cstIcms: '00',
    csosn: '',
    serviceCode: '',
    taxClassificationCode: '',
    isSubjectToSt: false,
    isExempt: false,
  });

  const catalogQ = useQuery({
    queryKey: ['fiscal-catalog-profiles', catSearch],
    queryFn: () => api<CatalogFiscalRow[]>(`/fiscal/catalog-profiles?search=${encodeURIComponent(catSearch)}`),
    enabled: tab === 'catalog',
  });

  const saveCatMut = useMutation({
    mutationFn: () => {
      if (!editingCat) throw new Error('Item não selecionado');
      return api(`/fiscal/catalog-profiles/${editingCat.id}`, {
        method: 'PUT',
        body: {
          ncm: catForm.ncm.trim() || undefined,
          cest: catForm.cest.trim() || undefined,
          originCode: catForm.originCode,
          defaultCfopInternal: catForm.defaultCfopInternal.trim() || undefined,
          defaultCfopInterstate: catForm.defaultCfopInterstate.trim() || undefined,
          cstIcms: catForm.cstIcms.trim() || undefined,
          csosn: catForm.csosn.trim() || undefined,
          serviceCode: catForm.serviceCode.trim() || undefined,
          taxClassificationCode: catForm.taxClassificationCode.trim() || undefined,
          isSubjectToSt: catForm.isSubjectToSt,
          isExempt: catForm.isExempt,
        },
      });
    },
    onSuccess: () => {
      setErrMsg(null);
      setMsg('Classificação fiscal do item atualizada.');
      setEditingCat(null);
      void qc.invalidateQueries({ queryKey: ['fiscal-catalog-profiles'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  // Reference Tables
  const [tableTypeFilter, setTableTypeFilter] = useState<string>('CFOP');
  const [tableSearch, setTableSearch] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importForm, setImportForm] = useState({
    tableType: 'NCM',
    version: 'TIPI-2026-SUP',
    source: 'Tabela Oficial RFB / CONFAZ',
    validFrom: '2026-01-01',
    linesText: '84714100;Computadores e unidades de processamento\n85176299;Outros aparelhos de telecomunicação',
  });

  const tablesQ = useQuery({
    queryKey: ['fiscal-ref-tables', tableTypeFilter],
    queryFn: () =>
      api<Array<{ id: string; tableType: string; version: string; source: string; validFrom: string; _count: { items: number } }>>(
        `/fiscal/reference-tables?tableType=${tableTypeFilter}`,
      ),
    enabled: tab === 'tables',
  });

  const itemsQ = useQuery({
    queryKey: ['fiscal-ref-items', tableTypeFilter, tableSearch],
    queryFn: () =>
      api<{
        data: Array<{ id: string; code: string; description: string; table: { version: string; source: string } }>;
      }>(
        `/fiscal/reference-items?tableType=${tableTypeFilter}&search=${encodeURIComponent(tableSearch)}&pageSize=100`,
      ),
    enabled: tab === 'tables',
  });

  const importMut = useMutation({
    mutationFn: () => {
      const items = importForm.linesText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const [code, ...rest] = line.split(';');
          return { code: code.trim(), description: rest.join(';').trim() || code.trim() };
        });
      return api('/fiscal/reference-tables/import', {
        method: 'POST',
        body: {
          tableType: importForm.tableType,
          version: importForm.version,
          source: importForm.source,
          validFrom: importForm.validFrom,
          items,
        },
      });
    },
    onSuccess: () => {
      setErrMsg(null);
      setMsg('Tabela oficial versionada importada com sucesso.');
      setImportOpen(false);
      void qc.invalidateQueries({ queryKey: ['fiscal-ref-tables'] });
      void qc.invalidateQueries({ queryKey: ['fiscal-ref-items'] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  return (
    <div>
      <PageHeader
        eyebrow="Cadastros & Classificações Fiscais"
        title="Perfis Fiscais & Tabelas Oficiais"
        description="Configuração tributária por empresa, NCM/CEST/CFOP/CST/cClassTrib em produtos e serviços, e tabelas referenciais versionadas."
        actions={
          <FiscalCompanySelect
            companies={companies}
            companyId={companyId}
            onChange={(id) => {
              setLoadedCompany('');
              setCompanyId(id);
            }}
          />
        }
      />

      {errMsg ? <ErrorBanner message={errMsg} /> : null}
      {msg ? (
        <div className="mb-4 rounded-lg border border-success/40 bg-success/10 px-4 py-2.5 text-sm text-ink">
          {msg}
        </div>
      ) : null}

      <div className="mb-6 flex flex-wrap gap-2 border-b border-line pb-3">
        <button
          type="button"
          className={tab === 'company' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
          onClick={() => setTab('company')}
        >
          Perfil Fiscal da Empresa
        </button>
        <button
          type="button"
          className={tab === 'catalog' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
          onClick={() => setTab('catalog')}
        >
          Classificação de Produtos & Serviços
        </button>
        <button
          type="button"
          className={tab === 'tables' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
          onClick={() => setTab('tables')}
        >
          Tabelas Oficiais (NCM / CEST / CFOP / CST / LC116)
        </button>
      </div>

      {tab === 'company' ? (
        profileQ.isLoading ? (
          <LoadingBlock />
        ) : (
          <div className="card-panel p-6">
            <h2 className="mb-4 font-display text-lg font-semibold text-ink">
              {profileQ.data?.legalName} ({profileQ.data?.document})
            </h2>
            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <label className="label">Regime Tributário</label>
                <select className="input" value={taxRegime} onChange={(e) => setTaxRegime(e.target.value)}>
                  {Object.entries(REGIME_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">Modo Reforma Tributária</label>
                <select className="input" value={taxReformMode} onChange={(e) => setTaxReformMode(e.target.value)}>
                  {Object.entries(REFORM_MODE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">Ambiente Preparatório</label>
                <select className="input" value={environment} onChange={(e) => setEnvironment(e.target.value)}>
                  <option value="HOMOLOGATION">Homologação (Interno)</option>
                  <option value="PRODUCTION">Produção (Requer certificado externo)</option>
                </select>
              </div>
              <div>
                <label className="label">UF Sede</label>
                <input className="input" maxLength={2} value={uf} onChange={(e) => setUf(e.target.value.toUpperCase())} />
              </div>
              <div>
                <label className="label">Código IBGE Município</label>
                <input className="input" value={municipalityCode} onChange={(e) => setMunicipalityCode(e.target.value)} placeholder="3550308" />
              </div>
              <div>
                <label className="label">Município</label>
                <input className="input" value={municipalityName} onChange={(e) => setMunicipalityName(e.target.value)} placeholder="São Paulo" />
              </div>
              <div>
                <label className="label">Inscrição Estadual (IE)</label>
                <input className="input" value={stateRegistration} onChange={(e) => setStateRegistration(e.target.value)} />
              </div>
              <div>
                <label className="label">Inscrição Municipal (IM)</label>
                <input className="input" value={municipalRegistration} onChange={(e) => setMunicipalRegistration(e.target.value)} />
              </div>
              <div>
                <label className="label">CNAE Principal</label>
                <input className="input" value={cnaeCode} onChange={(e) => setCnaeCode(e.target.value)} placeholder="6201501" />
              </div>
              <div className="md:col-span-2">
                <label className="label">Parceiro Fazendário Padrão (Contas a Pagar / Guias)</label>
                <select
                  className="input"
                  value={taxAuthorityPartnerId}
                  onChange={(e) => setTaxAuthorityPartnerId(e.target.value)}
                >
                  <option value="">Selecione um fornecedor fazendário (SEFAZ/RFB/Prefeitura)</option>
                  {(suppliersQ.data?.data || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.legalName} ({s.document})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="mt-6 flex items-center justify-between gap-4 border-t border-line pt-4">
              <span className="text-xs text-ink-muted">
                Segredos e certificados digitais A1/A3 nunca são armazenados no repositório ou banco relacional.
              </span>
              {hasPermission('fiscal.profiles.manage') ? (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={saveCompanyMut.isPending}
                  onClick={() => saveCompanyMut.mutate()}
                >
                  {saveCompanyMut.isPending ? 'Salvando...' : 'Salvar Perfil Fiscal'}
                </button>
              ) : null}
            </div>
          </div>
        )
      ) : null}

      {tab === 'catalog' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <input
              className="input max-w-sm"
              placeholder="Buscar produto ou serviço por código/nome..."
              value={catSearch}
              onChange={(e) => setCatSearch(e.target.value)}
            />
          </div>
          {catalogQ.isLoading ? (
            <LoadingBlock />
          ) : (catalogQ.data || []).length === 0 ? (
            <EmptyState title="Nenhum item de catálogo encontrado" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Item</th>
                    <th>Tipo</th>
                    <th>NCM / LC116</th>
                    <th>CEST</th>
                    <th>CFOP Padrão</th>
                    <th>CST / CSOSN</th>
                    <th>cClassTrib</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {(catalogQ.data || []).map((row) => (
                    <tr key={row.id}>
                      <td className="font-mono text-xs">{row.code}</td>
                      <td>{row.name}</td>
                      <td>{row.type === 'SERVICE' ? 'Serviço' : 'Produto'}</td>
                      <td className="font-mono text-xs">
                        {row.type === 'SERVICE' ? row.fiscalProfile?.serviceCode || '—' : row.fiscalProfile?.ncm || '—'}
                      </td>
                      <td className="font-mono text-xs">{row.fiscalProfile?.cest || '—'}</td>
                      <td className="font-mono text-xs">
                        {row.fiscalProfile?.defaultCfopInternal || '—'} / {row.fiscalProfile?.defaultCfopInterstate || '—'}
                      </td>
                      <td className="font-mono text-xs">
                        {row.fiscalProfile?.cstIcms || row.fiscalProfile?.csosn || '—'}
                      </td>
                      <td className="font-mono text-xs">{row.fiscalProfile?.taxClassificationCode || '—'}</td>
                      <td className="text-right">
                        {hasPermission('fiscal.catalog.manage') ? (
                          <button
                            type="button"
                            className="btn-secondary px-2.5 py-1 text-xs"
                            onClick={() => {
                              const fp = row.fiscalProfile;
                              setEditingCat(row);
                              setCatForm({
                                ncm: fp?.ncm || '',
                                cest: fp?.cest || '',
                                originCode: fp?.originCode || '0',
                                defaultCfopInternal: fp?.defaultCfopInternal || (row.type === 'SERVICE' ? '5933' : '5102'),
                                defaultCfopInterstate: fp?.defaultCfopInterstate || (row.type === 'SERVICE' ? '6933' : '6102'),
                                cstIcms: fp?.cstIcms || '00',
                                csosn: fp?.csosn || '',
                                serviceCode: fp?.serviceCode || '',
                                taxClassificationCode: fp?.taxClassificationCode || '',
                                isSubjectToSt: fp?.isSubjectToSt ?? false,
                                isExempt: fp?.isExempt ?? false,
                              });
                            }}
                          >
                            Editar Fiscal
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {editingCat ? (
            <Modal open title={`Dados Fiscais: ${editingCat.code} — ${editingCat.name}`} onClose={() => setEditingCat(null)}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">NCM (8 dígitos)</label>
                  <input className="input" maxLength={8} value={catForm.ncm} onChange={(e) => setCatForm({ ...catForm, ncm: e.target.value })} />
                </div>
                <div>
                  <label className="label">CEST (7 dígitos)</label>
                  <input className="input" maxLength={7} value={catForm.cest} onChange={(e) => setCatForm({ ...catForm, cest: e.target.value })} />
                </div>
                <div>
                  <label className="label">Origem (0 a 8)</label>
                  <input className="input" maxLength={1} value={catForm.originCode} onChange={(e) => setCatForm({ ...catForm, originCode: e.target.value })} />
                </div>
                <div>
                  <label className="label">Código Serviço LC 116</label>
                  <input className="input" value={catForm.serviceCode} onChange={(e) => setCatForm({ ...catForm, serviceCode: e.target.value })} placeholder="01.07" />
                </div>
                <div>
                  <label className="label">CFOP Interno Padrão</label>
                  <input className="input" maxLength={4} value={catForm.defaultCfopInternal} onChange={(e) => setCatForm({ ...catForm, defaultCfopInternal: e.target.value })} />
                </div>
                <div>
                  <label className="label">CFOP Interestadual Padrão</label>
                  <input className="input" maxLength={4} value={catForm.defaultCfopInterstate} onChange={(e) => setCatForm({ ...catForm, defaultCfopInterstate: e.target.value })} />
                </div>
                <div>
                  <label className="label">CST ICMS</label>
                  <input className="input" maxLength={3} value={catForm.cstIcms} onChange={(e) => setCatForm({ ...catForm, cstIcms: e.target.value })} />
                </div>
                <div>
                  <label className="label">CSOSN (Simples Nacional)</label>
                  <input className="input" maxLength={4} value={catForm.csosn} onChange={(e) => setCatForm({ ...catForm, csosn: e.target.value })} />
                </div>
                <div className="sm:col-span-2">
                  <label className="label">cClassTrib IBS/CBS (Reforma Tributária)</label>
                  <input className="input" value={catForm.taxClassificationCode} onChange={(e) => setCatForm({ ...catForm, taxClassificationCode: e.target.value })} placeholder="000001" />
                </div>
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" className="btn-secondary" onClick={() => setEditingCat(null)}>
                  Cancelar
                </button>
                <button type="button" className="btn-primary" disabled={saveCatMut.isPending} onClick={() => saveCatMut.mutate()}>
                  {saveCatMut.isPending ? 'Salvando...' : 'Salvar Classificação'}
                </button>
              </div>
            </Modal>
          ) : null}
        </div>
      ) : null}

      {tab === 'tables' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <select
                className="input w-auto"
                value={tableTypeFilter}
                onChange={(e) => setTableTypeFilter(e.target.value)}
                aria-label="Tipo de tabela fiscal"
              >
                {TABLE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <input
                className="input w-64"
                placeholder="Filtrar código ou descrição..."
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
              />
            </div>
            {hasPermission('fiscal.tables.manage') ? (
              <button type="button" className="btn-primary text-xs" onClick={() => setImportOpen(true)}>
                Importar Tabela Versionada
              </button>
            ) : null}
          </div>

          {(tablesQ.data || []).length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {(tablesQ.data || []).map((tb) => (
                <div key={tb.id} className="rounded-lg border border-line bg-canvas-raised px-3 py-2 text-xs">
                  <span className="font-semibold text-ink">{tb.version}</span>{' '}
                  <span className="text-ink-muted">({tb._count.items} itens • vigência {fmtDate(tb.validFrom)})</span>
                  <div className="text-[11px] text-ink-faint">{tb.source}</div>
                </div>
              ))}
            </div>
          ) : null}

          {itemsQ.isLoading ? (
            <LoadingBlock />
          ) : (itemsQ.data?.data || []).length === 0 ? (
            <EmptyState title="Nenhum código encontrado nesta tabela" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Descrição Oficial</th>
                    <th>Versão</th>
                    <th>Origem</th>
                  </tr>
                </thead>
                <tbody>
                  {(itemsQ.data?.data || []).map((item) => (
                    <tr key={item.id}>
                      <td className="font-mono text-xs font-semibold">{item.code}</td>
                      <td>{item.description}</td>
                      <td className="text-xs text-ink-muted">{item.table.version}</td>
                      <td className="text-xs text-ink-faint">{item.table.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {importOpen ? (
            <Modal open title="Importar Tabela Oficial Versionada" onClose={() => setImportOpen(false)}>
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label">Tipo de Tabela</label>
                    <select
                      className="input"
                      value={importForm.tableType}
                      onChange={(e) => setImportForm({ ...importForm, tableType: e.target.value })}
                    >
                      {TABLE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">Versão</label>
                    <input
                      className="input"
                      value={importForm.version}
                      onChange={(e) => setImportForm({ ...importForm, version: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">Origem Normativa</label>
                    <input
                      className="input"
                      value={importForm.source}
                      onChange={(e) => setImportForm({ ...importForm, source: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">Vigência Inicial</label>
                    <input
                      type="date"
                      className="input"
                      value={importForm.validFrom}
                      onChange={(e) => setImportForm({ ...importForm, validFrom: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <label className="label">Itens (código;descrição por linha)</label>
                  <textarea
                    className="input font-mono text-xs"
                    rows={5}
                    value={importForm.linesText}
                    onChange={(e) => setImportForm({ ...importForm, linesText: e.target.value })}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-secondary" onClick={() => setImportOpen(false)}>
                    Cancelar
                  </button>
                  <button type="button" className="btn-primary" disabled={importMut.isPending} onClick={() => importMut.mutate()}>
                    {importMut.isPending ? 'Importando...' : 'Importar Tabela'}
                  </button>
                </div>
              </div>
            </Modal>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
