import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { fmtDate, fmtMoney } from '../../components/module-ui';
import { FiscalCompanySelect } from './FiscalCompanySelect';
import {
  DOC_MODEL_LABELS,
  DOC_STATUS_LABELS,
  fiscalStatusBadgeClass,
  OPERATION_TYPE_LABELS,
  useFiscalCompany,
} from './fiscal-types';

interface FiscalDocRow {
  id: string;
  number: string;
  model: string;
  series: string;
  direction: 'INBOUND' | 'OUTBOUND';
  operationType: string;
  scope: string;
  status: string;
  transmissionStatus: string;
  issueDate: string;
  originUf: string;
  destUf: string;
  totalTaxes: string;
  totalDocument: string;
  sourceDocType?: string | null;
  sourceDocNumber?: string | null;
  partner?: { legalName: string; tradeName?: string | null } | null;
  period?: { code: string } | null;
}

export function FiscalDocumentsPage() {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const qc = useQueryClient();
  const { companies, companyId, setCompanyId } = useFiscalCompany();
  const [statusFilter, setStatusFilter] = useState('');
  const [directionFilter, setDirectionFilter] = useState('');
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const [docForm, setDocForm] = useState({
    model: 'NFE',
    direction: 'OUTBOUND' as 'INBOUND' | 'OUTBOUND',
    operationType: 'SALE',
    originUf: 'SP',
    destUf: 'SP',
    itemCode: 'PROD-001',
    itemName: 'Mercadoria Tributada Padrão',
    ncm: '84713019',
    cfop: '5102',
    quantity: '1',
    unitPrice: '1000.00',
    notes: '',
  });

  const [sourceForm, setSourceForm] = useState({
    sourceDocType: 'SALES_ORDER',
    sourceDocId: '',
    prepareImmediately: true,
  });

  const docsQ = useQuery({
    queryKey: ['fiscal-documents', companyId, statusFilter, directionFilter, search],
    queryFn: () => {
      const qs = new URLSearchParams({ companyId, pageSize: '50' });
      if (statusFilter) qs.set('status', statusFilter);
      if (directionFilter) qs.set('direction', directionFilter);
      if (search.trim()) qs.set('search', search.trim());
      return api<{ data: FiscalDocRow[] }>(`/fiscal/documents?${qs.toString()}`);
    },
    enabled: Boolean(companyId),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api<FiscalDocRow>('/fiscal/documents', {
        method: 'POST',
        body: {
          companyId,
          model: docForm.model,
          direction: docForm.direction,
          operationType: docForm.operationType,
          originUf: docForm.originUf.toUpperCase(),
          destUf: docForm.destUf.toUpperCase(),
          notes: docForm.notes || undefined,
          items: [
            {
              itemCode: docForm.itemCode,
              itemName: docForm.itemName,
              itemType: docForm.model === 'NFSE' ? 'SERVICE' : 'PRODUCT',
              ncm: docForm.model === 'NFSE' ? undefined : docForm.ncm,
              cfop: docForm.cfop,
              quantity: docForm.quantity,
              unitPrice: docForm.unitPrice,
            },
          ],
        },
      }),
    onSuccess: (created) => {
      setErrMsg(null);
      setCreateOpen(false);
      void qc.invalidateQueries({ queryKey: ['fiscal-documents'] });
      navigate(`/fiscal/documents/${created.id}`);
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const sourceMut = useMutation({
    mutationFn: () =>
      api<FiscalDocRow>('/fiscal/documents/from-source', {
        method: 'POST',
        body: sourceForm,
      }),
    onSuccess: (created) => {
      setErrMsg(null);
      setSourceOpen(false);
      void qc.invalidateQueries({ queryKey: ['fiscal-documents'] });
      navigate(`/fiscal/documents/${created.id}`);
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Operações & Documentos Fiscais"
        title="Documentos Fiscais"
        description="Preparação interna de NF-e, NFC-e, NFS-e, entradas e devoluções com snapshot tributário imutável. Documentos internos permanecem explicitamente não transmitidos até integração externa."
        actions={
          <div className="flex flex-wrap gap-2">
            <FiscalCompanySelect companies={companies} companyId={companyId} onChange={setCompanyId} />
            {hasPermission('fiscal.documents.create') ? (
              <>
                <button type="button" className="btn-secondary text-xs" onClick={() => setSourceOpen(true)}>
                  Preparar de Origem ERP
                </button>
                <button type="button" className="btn-primary text-xs" onClick={() => setCreateOpen(true)}>
                  Novo Documento Fiscal
                </button>
              </>
            ) : null}
          </div>
        }
      />

      {errMsg ? <ErrorBanner message={errMsg} /> : null}

      <div className="flex flex-wrap gap-3">
        <input
          className="input w-72"
          placeholder="Buscar por número, origem ou chave..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          ariaLabel="Filtrar direção fiscal"
          className="w-48"
          value={directionFilter}
          onChange={setDirectionFilter}
          options={[
            { value: '', label: 'Entrada & Saída' },
            { value: 'OUTBOUND', label: 'Saída' },
            { value: 'INBOUND', label: 'Entrada' },
          ]}
        />
        <Select
          ariaLabel="Filtrar status fiscal"
          className="w-56"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: '', label: 'Todos os status' },
            ...Object.entries(DOC_STATUS_LABELS).map(([k, v]) => ({ value: k, label: v })),
          ]}
        />
      </div>

      {docsQ.isLoading ? (
        <LoadingBlock />
      ) : (docsQ.data?.data || []).length === 0 ? (
        <EmptyState
          title="Nenhum documento fiscal emitido"
          hint="Crie um documento manualmente ou prepare diretamente a partir de um Pedido de Venda, Expedição ou Recebimento."
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Número</th>
                <th>Modelo / Dir.</th>
                <th>Operação</th>
                <th>Emissão</th>
                <th>UF</th>
                <th>Origem ERP</th>
                <th className="text-right">Tributos</th>
                <th className="text-right">Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(docsQ.data?.data || []).map((doc) => (
                <tr key={doc.id}>
                  <td>
                    <Link to={`/fiscal/documents/${doc.id}`} className="font-mono text-xs font-semibold text-accent-strong hover:underline">
                      {doc.number}
                    </Link>
                  </td>
                  <td className="text-xs">
                    {DOC_MODEL_LABELS[doc.model] || doc.model} •{' '}
                    {doc.direction === 'INBOUND' ? 'Entrada' : 'Saída'}
                  </td>
                  <td className="text-xs">{OPERATION_TYPE_LABELS[doc.operationType] || doc.operationType}</td>
                  <td className="text-xs">{fmtDate(doc.issueDate)}</td>
                  <td className="font-mono text-xs">
                    {doc.originUf} → {doc.destUf}
                  </td>
                  <td className="text-xs text-ink-muted">
                    {doc.sourceDocType ? `${doc.sourceDocType} ${doc.sourceDocNumber || ''}` : 'Manual'}
                  </td>
                  <td className="text-right tabular-nums">{fmtMoney(doc.totalTaxes)}</td>
                  <td className="text-right font-semibold tabular-nums">{fmtMoney(doc.totalDocument)}</td>
                  <td>
                    <span className={fiscalStatusBadgeClass(doc.status)}>
                      {DOC_STATUS_LABELS[doc.status] || doc.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {createOpen ? (
        <Modal open title="Novo Documento Fiscal (Rascunho Interno)" onClose={() => setCreateOpen(false)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Modelo</label>
              <Select
                ariaLabel="Modelo"
                value={docForm.model}
                onChange={(val) => setDocForm({ ...docForm, model: val })}
                options={Object.entries(DOC_MODEL_LABELS).map(([k, v]) => ({ value: k, label: v }))}
              />
            </div>
            <div>
              <label className="label">Direção</label>
              <Select
                ariaLabel="Direção"
                value={docForm.direction}
                onChange={(val) => setDocForm({ ...docForm, direction: val as 'INBOUND' | 'OUTBOUND' })}
                options={[
                  { value: 'OUTBOUND', label: 'Saída' },
                  { value: 'INBOUND', label: 'Entrada' },
                ]}
              />
            </div>
            <div>
              <label className="label">Operação</label>
              <Select
                ariaLabel="Operação"
                value={docForm.operationType}
                onChange={(val) => setDocForm({ ...docForm, operationType: val })}
                options={Object.entries(OPERATION_TYPE_LABELS).map(([k, v]) => ({ value: k, label: v }))}
              />
            </div>
            <div>
              <label className="label">UF Origem / Destino</label>
              <div className="flex gap-2">
                <input className="input" maxLength={2} value={docForm.originUf} onChange={(e) => setDocForm({ ...docForm, originUf: e.target.value.toUpperCase() })} />
                <input className="input" maxLength={2} value={docForm.destUf} onChange={(e) => setDocForm({ ...docForm, destUf: e.target.value.toUpperCase() })} />
              </div>
            </div>
            <div>
              <label className="label">Código Item</label>
              <input className="input" value={docForm.itemCode} onChange={(e) => setDocForm({ ...docForm, itemCode: e.target.value })} />
            </div>
            <div>
              <label className="label">Descrição Item</label>
              <input className="input" value={docForm.itemName} onChange={(e) => setDocForm({ ...docForm, itemName: e.target.value })} />
            </div>
            <div>
              <label className="label">NCM (8 dígitos)</label>
              <input className="input" maxLength={8} value={docForm.ncm} onChange={(e) => setDocForm({ ...docForm, ncm: e.target.value })} />
            </div>
            <div>
              <label className="label">CFOP (4 dígitos)</label>
              <input className="input" maxLength={4} value={docForm.cfop} onChange={(e) => setDocForm({ ...docForm, cfop: e.target.value })} />
            </div>
            <div>
              <label className="label">Quantidade</label>
              <input className="input" value={docForm.quantity} onChange={(e) => setDocForm({ ...docForm, quantity: e.target.value })} />
            </div>
            <div>
              <label className="label">Preço Unitário (R$)</label>
              <input className="input" value={docForm.unitPrice} onChange={(e) => setDocForm({ ...docForm, unitPrice: e.target.value })} />
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary" disabled={createMut.isPending} onClick={() => createMut.mutate()}>
              {createMut.isPending ? 'Criando...' : 'Criar Documento'}
            </button>
          </div>
        </Modal>
      ) : null}

      {sourceOpen ? (
        <Modal open title="Preparar Documento Fiscal de Origem ERP" onClose={() => setSourceOpen(false)}>
          <div className="space-y-3">
            <div>
              <label className="label">Tipo de Documento de Origem</label>
              <Select
                ariaLabel="Tipo de Documento de Origem"
                value={sourceForm.sourceDocType}
                onChange={(val) => setSourceForm({ ...sourceForm, sourceDocType: val })}
                options={[
                  { value: 'SALES_ORDER', label: 'Pedido de Venda (SALES_ORDER)' },
                  { value: 'SHIPMENT', label: 'Expedição (SHIPMENT)' },
                  { value: 'GOODS_RECEIPT', label: 'Recebimento de Compra (GOODS_RECEIPT)' },
                  { value: 'STOCK_TRANSFER', label: 'Transferência de Estoque (STOCK_TRANSFER)' },
                ]}
              />
            </div>
            <div>
              <label className="label">UUID do Documento de Origem</label>
              <input
                className="input font-mono text-xs"
                value={sourceForm.sourceDocId}
                onChange={(e) => setSourceForm({ ...sourceForm, sourceDocId: e.target.value })}
                placeholder="00000000-0000-0000-0000-000000000000"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-ink-muted">
              <input
                type="checkbox"
                checked={sourceForm.prepareImmediately}
                onChange={(e) => setSourceForm({ ...sourceForm, prepareImmediately: e.target.checked })}
              />
              Validar e gerar rascunho XML interno imediatamente (sem transmissão SEFAZ)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setSourceOpen(false)}>
                Cancelar
              </button>
              <button type="button" className="btn-primary" disabled={sourceMut.isPending} onClick={() => sourceMut.mutate()}>
                {sourceMut.isPending ? 'Preparando...' : 'Gerar Documento Fiscal'}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
