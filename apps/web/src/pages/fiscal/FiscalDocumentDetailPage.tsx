import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { fmtDateTime, fmtMoney, Section } from '../../components/module-ui';
import {
  DOC_MODEL_LABELS,
  DOC_STATUS_LABELS,
  fiscalStatusBadgeClass,
  TAX_TYPE_LABELS,
} from './fiscal-types';

interface FiscalDocumentDetail {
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
  taxRegimeSnapshot: string;
  totalProducts: string;
  totalServices: string;
  totalTaxBase: string;
  totalTaxes: string;
  totalCredit: string;
  totalDocument: string;
  xmlContent?: string | null;
  sourceDocType?: string | null;
  sourceDocNumber?: string | null;
  company: { legalName: string; document: string };
  period?: { code: string; status: string } | null;
  returnedDocument?: { id: string; number: string } | null;
  returnDocuments: Array<{ id: string; number: string; status: string }>;
  items: Array<{
    id: string;
    lineNumber: number;
    itemCode: string;
    itemName: string;
    ncm?: string | null;
    cfop: string;
    quantity: string;
    unitPrice: string;
    netTotal: string;
    totalTaxes: string;
    taxes: Array<{
      id: string;
      taxType: string;
      ruleCodeSnapshot: string;
      ruleVersionNumber: number;
      legalBasis: string;
      taxableBase: string;
      ratePercent: string;
      taxAmount: string;
      creditAmount: string;
      isExempt: boolean;
    }>;
  }>;
  events: Array<{
    id: string;
    eventType: string;
    reason?: string | null;
    createdAt: string;
  }>;
}

export function FiscalDocumentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { hasPermission } = useAuth();
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [actionModal, setActionModal] = useState<'cancel' | 'void' | 'return' | null>(null);
  const [reason, setReason] = useState('');

  const docQ = useQuery({
    queryKey: ['fiscal-document', id],
    queryFn: () => api<FiscalDocumentDetail>(`/fiscal/documents/${id}`),
    enabled: Boolean(id),
  });

  const prepareMut = useMutation({
    mutationFn: () => api(`/fiscal/documents/${id}/prepare`, { method: 'POST', body: {} }),
    onSuccess: () => {
      setErrMsg(null);
      void qc.invalidateQueries({ queryKey: ['fiscal-document', id] });
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  const actionMut = useMutation({
    mutationFn: () => {
      if (actionModal === 'cancel') {
        return api<FiscalDocumentDetail>(`/fiscal/documents/${id}/cancel`, {
          method: 'POST',
          body: { reason },
        });
      }
      if (actionModal === 'void') {
        return api<FiscalDocumentDetail>(`/fiscal/documents/${id}/void`, {
          method: 'POST',
          body: { reason },
        });
      }
      return api<FiscalDocumentDetail>(`/fiscal/documents/${id}/return`, {
        method: 'POST',
        body: { reason },
      });
    },
    onSuccess: (res) => {
      setErrMsg(null);
      const wasReturn = actionModal === 'return';
      setActionModal(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['fiscal-document', id] });
      if (wasReturn && res?.id && res.id !== id) {
        navigate(`/fiscal/documents/${res.id}`);
      }
    },
    onError: (e) => setErrMsg(queryErrorMessage(e)),
  });

  if (docQ.isLoading) return <LoadingBlock />;
  if (docQ.error) return <ErrorBanner message={queryErrorMessage(docQ.error)} />;
  const doc = docQ.data;
  if (!doc) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Documento Fiscal • Snapshot Tributário"
        title={`${doc.number} — ${DOC_MODEL_LABELS[doc.model] || doc.model}`}
        description={`Emitente: ${doc.company.legalName} (${doc.company.document}) • Regime snapshot: ${doc.taxRegimeSnapshot} • Situação transmissão: ${doc.transmissionStatus}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/fiscal/documents" className="btn-secondary text-xs">
              Voltar
            </Link>
            {['DRAFT', 'VALIDATED'].includes(doc.status) && hasPermission('fiscal.documents.prepare') ? (
              <button type="button" className="btn-primary text-xs" disabled={prepareMut.isPending} onClick={() => prepareMut.mutate()}>
                {prepareMut.isPending ? 'Validando...' : 'Preparar XML Interno'}
              </button>
            ) : null}
            {!['CANCELLED', 'VOIDED_INUTILIZED'].includes(doc.status) && hasPermission('fiscal.documents.create') ? (
              <button type="button" className="btn-secondary text-xs" onClick={() => setActionModal('return')}>
                Gerar Devolução
              </button>
            ) : null}
            {doc.status === 'DRAFT' && hasPermission('fiscal.documents.void') ? (
              <button type="button" className="btn-secondary text-xs" onClick={() => setActionModal('void')}>
                Inutilizar
              </button>
            ) : null}
            {!['CANCELLED', 'VOIDED_INUTILIZED'].includes(doc.status) && hasPermission('fiscal.documents.cancel') ? (
              <button type="button" className="btn-danger text-xs" onClick={() => setActionModal('cancel')}>
                Cancelar
              </button>
            ) : null}
          </div>
        }
      />

      {errMsg ? <ErrorBanner message={errMsg} /> : null}

      <div className="rounded-lg border border-warn/40 bg-warn/10 px-4 py-2.5 text-xs text-ink">
        <strong>Aviso de Conformidade:</strong> A preparação e armazenamento de XML neste documento são estritamente internos ({doc.transmissionStatus}). Nenhuma autorização oficial SEFAZ/Prefeitura é declarada sem retorno de provedor fiscal homologado.
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="card-panel p-4">
          <div className="text-xs text-ink-faint">Status</div>
          <div className="mt-1">
            <span className={fiscalStatusBadgeClass(doc.status)}>{DOC_STATUS_LABELS[doc.status] || doc.status}</span>
          </div>
        </div>
        <div className="card-panel p-4">
          <div className="text-xs text-ink-faint">Escopo & Rota UF</div>
          <div className="mt-1 text-sm font-semibold text-ink">
            {doc.scope} ({doc.originUf} → {doc.destUf})
          </div>
        </div>
        <div className="card-panel p-4">
          <div className="text-xs text-ink-faint">Total Tributos / Crédito</div>
          <div className="mt-1 text-sm font-semibold text-ink tabular-nums">
            {fmtMoney(doc.totalTaxes)} / Créd. {fmtMoney(doc.totalCredit)}
          </div>
        </div>
        <div className="card-panel p-4">
          <div className="text-xs text-ink-faint">Total do Documento</div>
          <div className="mt-1 text-base font-semibold text-accent-strong tabular-nums">
            {fmtMoney(doc.totalDocument)}
          </div>
        </div>
      </div>

      <Section title="Itens e Snapshots Tributários">
        <div className="space-y-4">
          {doc.items.map((item) => (
            <div key={item.id} className="rounded-lg border border-line bg-canvas-raised p-4">
              <div className="mb-3 flex flex-wrap justify-between gap-2 border-b border-line pb-2 text-sm">
                <div>
                  <strong>
                    #{item.lineNumber} {item.itemCode}
                  </strong>{' '}
                  — {item.itemName} (NCM {item.ncm || '—'} • CFOP {item.cfop})
                </div>
                <div className="tabular-nums">
                  Qtd {item.quantity} × {fmtMoney(item.unitPrice)} = <strong>{fmtMoney(item.netTotal)}</strong>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Tributo</th>
                      <th>Regra Snapshot</th>
                      <th>Fundamento Legal</th>
                      <th className="text-right">Base</th>
                      <th className="text-right">Alíquota</th>
                      <th className="text-right">Imposto</th>
                      <th className="text-right">Crédito</th>
                    </tr>
                  </thead>
                  <tbody>
                    {item.taxes.map((t) => (
                      <tr key={t.id}>
                        <td className="font-medium">{TAX_TYPE_LABELS[t.taxType] || t.taxType}</td>
                        <td className="font-mono text-xs">
                          {t.ruleCodeSnapshot} (v{t.ruleVersionNumber})
                        </td>
                        <td className="text-xs text-ink-muted">{t.legalBasis}</td>
                        <td className="text-right tabular-nums">{fmtMoney(t.taxableBase)}</td>
                        <td className="text-right tabular-nums">{Number(t.ratePercent).toFixed(2)}%</td>
                        <td className="text-right font-semibold tabular-nums">{fmtMoney(t.taxAmount)}</td>
                        <td className="text-right tabular-nums">{fmtMoney(t.creditAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </Section>

      {doc.xmlContent ? (
        <Section title="XML Rascunho Interno (Não Transmitido)">
          <pre className="max-h-72 overflow-auto rounded-lg border border-line bg-canvas p-4 font-mono text-xs text-ink-muted">
            {doc.xmlContent}
          </pre>
        </Section>
      ) : null}

      <Section title="Histórico de Eventos Fiscais">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Evento</th>
                <th>Descrição</th>
                <th>Data/Hora</th>
              </tr>
            </thead>
            <tbody>
              {doc.events.map((ev) => (
                <tr key={ev.id}>
                  <td className="font-mono text-xs font-semibold">{ev.eventType}</td>
                  <td>{ev.reason || '—'}</td>
                  <td className="text-xs text-ink-muted">{fmtDateTime(ev.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {actionModal ? (
        <Modal
          open
          title={
            actionModal === 'cancel'
              ? 'Cancelar Documento Fiscal'
              : actionModal === 'void'
                ? 'Inutilizar Numeração Interna'
                : 'Gerar Documento Fiscal de Devolução'
          }
          onClose={() => setActionModal(null)}
        >
          <div className="space-y-3">
            <div>
              <label className="label">Justificativa Obrigatória</label>
              <textarea
                className="input"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Descreva o motivo fiscal..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setActionModal(null)}>
                Fechar
              </button>
              <button
                type="button"
                className={actionModal === 'cancel' ? 'btn-danger' : 'btn-primary'}
                disabled={!reason.trim() || actionMut.isPending}
                onClick={() => actionMut.mutate()}
              >
                {actionMut.isPending ? 'Processando...' : 'Confirmar'}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
