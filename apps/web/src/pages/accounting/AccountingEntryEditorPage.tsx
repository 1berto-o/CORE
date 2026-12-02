import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { queryErrorMessage } from '../../lib/query-errors';
import { EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader } from '../../components/ui';
import { Select } from '../../components/Select';
import { fmtDate, fmtDateTime, fmtMoney, InfoCard, Section, StatusPill, todayIso, toDateInput } from '../../components/module-ui';
import {
  AccountingAccountItem,
  AccountingChartItem,
  AccountingJournalItem,
  ENTRY_ORIGIN_LABELS,
  useAccountingCompany,
} from './accounting-types';
import { CompanySelector } from './AccountingCompanySelector';

interface EntryLineForm {
  accountId: string;
  nature: 'DEBIT' | 'CREDIT';
  amount: string;
  memo: string;
  costCenterId: string;
}

interface EntryDetailResponse {
  id: string;
  companyId: string;
  journalId: string;
  number: string;
  entryOrigin: string;
  status: 'DRAFT' | 'POSTED' | 'REVERSED';
  documentDate: string;
  competenceDate: string;
  postingDate?: string | null;
  postedAt?: string | null;
  memo: string;
  currency: string;
  totalDebit: string;
  totalCredit: string;
  sourceModule?: string | null;
  sourceDocType?: string | null;
  sourceDocId?: string | null;
  sourceDocNumber?: string | null;
  company?: { id: string; tradeName?: string | null; legalName: string };
  journal: { id: string; code: string; name: string };
  period: { id: string; code: string; name: string; status: string };
  reversalRecord?: { reason: string; reversalEntry: { id: string; number: string } } | null;
  reversedRecord?: { reason: string; originalEntry: { id: string; number: string } } | null;
  lines: Array<{
    id: string;
    lineNumber: number;
    accountId: string;
    nature: 'DEBIT' | 'CREDIT';
    amount: string;
    memo?: string | null;
    costCenterId?: string | null;
    costCenter?: { id: string; code: string; name: string } | null;
    project?: { id: string; number: string; name: string } | null;
    account: { id: string; code: string; name: string; nature: string };
  }>;
}

export function AccountingEntryEditorPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { hasPermission } = useAuth();
  const { companies, companyId, setCompanyId } = useAccountingCompany();

  const [journalId, setJournalId] = useState('');
  const [documentDate, setDocumentDate] = useState(todayIso());
  const [competenceDate, setCompetenceDate] = useState(todayIso());
  const [memo, setMemo] = useState('');
  const [lines, setLines] = useState<EntryLineForm[]>([
    { accountId: '', nature: 'DEBIT', amount: '', memo: '', costCenterId: '' },
    { accountId: '', nature: 'CREDIT', amount: '', memo: '', costCenterId: '' },
  ]);

  const [showReverseModal, setShowReverseModal] = useState(false);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseDate, setReverseDate] = useState(todayIso());

  const entryQ = useQuery({
    queryKey: ['accounting-entry', id],
    queryFn: () => api<EntryDetailResponse>(`/accounting/entries/${id}`),
    enabled: !isNew && Boolean(id),
  });

  const activeCompanyId = !isNew && entryQ.data ? entryQ.data.companyId : companyId;

  const journalsQ = useQuery({
    queryKey: ['accounting-journals', activeCompanyId],
    queryFn: () =>
      api<AccountingJournalItem[]>(`/accounting/journals${activeCompanyId ? `?companyId=${activeCompanyId}` : ''}`),
    enabled: Boolean(activeCompanyId),
  });

  const chartsQ = useQuery({
    queryKey: ['accounting-charts', activeCompanyId],
    queryFn: () =>
      api<AccountingChartItem[]>(`/accounting/charts${activeCompanyId ? `?companyId=${activeCompanyId}` : ''}`),
    enabled: Boolean(activeCompanyId),
  });

  const defaultChartId =
    (chartsQ.data || []).find((c) => !c.isTemplate && c.isDefault)?.id ||
    (chartsQ.data || []).find((c) => !c.isTemplate)?.id ||
    '';

  const accountsQ = useQuery({
    queryKey: ['accounting-accounts', defaultChartId],
    queryFn: () => api<AccountingAccountItem[]>(`/accounting/charts/${defaultChartId}/accounts`),
    enabled: Boolean(defaultChartId),
  });

  const costCentersQ = useQuery({
    queryKey: ['accounting-cost-centers'],
    queryFn: () => api<Array<{ id: string; code: string; name: string }>>('/cost-centers'),
    enabled: hasPermission('cost_centers.manage') || hasPermission('accounting.entries.create'),
  });

  useEffect(() => {
    if (isNew && (journalsQ.data || []).length > 0 && !journalId) {
      const def = journalsQ.data!.find((j) => j.code === 'DIARIO') || journalsQ.data![0];
      setJournalId(def.id);
    }
  }, [isNew, journalsQ.data, journalId]);

  useEffect(() => {
    if (!isNew && entryQ.data) {
      const e = entryQ.data;
      setJournalId(e.journalId);
      setDocumentDate(toDateInput(e.documentDate));
      setCompetenceDate(toDateInput(e.competenceDate));
      setMemo(e.memo);
      setLines(
        e.lines.map((l) => ({
          accountId: l.accountId,
          nature: l.nature,
          amount: String(Number(l.amount).toFixed(2)),
          memo: l.memo || '',
          costCenterId: l.costCenterId || '',
        })),
      );
    }
  }, [isNew, entryQ.data]);

  const analyticalAccounts = (accountsQ.data || []).filter(
    (a) => a.isAnalytical && a.status === 'ACTIVE',
  );

  // Live Debit/Credit calculation (cents precision to avoid display drift)
  const totals = lines.reduce(
    (acc, l) => {
      const n = Number((l.amount || '0').replace(',', '.'));
      if (!Number.isFinite(n) || n <= 0) return acc;
      const cents = Math.round(n * 100);
      if (l.nature === 'DEBIT') acc.debitCents += cents;
      else acc.creditCents += cents;
      return acc;
    },
    { debitCents: 0, creditCents: 0 },
  );
  const diffCents = totals.debitCents - totals.creditCents;
  const isBalancedPreview =
    lines.length >= 2 &&
    totals.debitCents > 0 &&
    diffCents === 0 &&
    lines.every((l) => l.accountId && Number((l.amount || '0').replace(',', '.')) > 0);

  const buildPayloadLines = () =>
    lines.map((l) => ({
      accountId: l.accountId,
      nature: l.nature,
      amount: (l.amount || '0').replace(',', '.'),
      memo: l.memo.trim() || undefined,
      costCenterId: l.costCenterId || null,
    }));

  const saveDraftMut = useMutation({
    mutationFn: (postImmediately: boolean) => {
      if (isNew) {
        return api<EntryDetailResponse>('/accounting/entries', {
          method: 'POST',
          body: {
            companyId: activeCompanyId || undefined,
            journalId,
            documentDate,
            competenceDate,
            memo,
            postImmediately,
            lines: buildPayloadLines(),
          },
        });
      }
      return api<EntryDetailResponse>(`/accounting/entries/${id}`, {
        method: 'PATCH',
        body: {
          journalId,
          documentDate,
          competenceDate,
          memo,
          lines: buildPayloadLines(),
        },
      });
    },
    onSuccess: async (saved, postImmediately) => {
      if (!isNew && postImmediately) {
        await api(`/accounting/entries/${saved.id}/post`, { method: 'POST' });
      }
      qc.invalidateQueries({ queryKey: ['accounting-entries'] });
      qc.invalidateQueries({ queryKey: ['accounting-entry', saved.id] });
      if (isNew) {
        navigate(`/accounting/entries/${saved.id}`);
      }
    },
  });

  const postExistingMut = useMutation({
    mutationFn: () => api<EntryDetailResponse>(`/accounting/entries/${id}/post`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounting-entries'] });
      qc.invalidateQueries({ queryKey: ['accounting-entry', id] });
    },
  });

  const deleteDraftMut = useMutation({
    mutationFn: () => api(`/accounting/entries/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['accounting-entries'] });
      navigate('/accounting/entries');
    },
  });

  const reverseMut = useMutation({
    mutationFn: () =>
      api<EntryDetailResponse>(`/accounting/entries/${id}/reverse`, {
        method: 'POST',
        body: { reason: reverseReason, reversalDate: reverseDate },
      }),
    onSuccess: (rev) => {
      setShowReverseModal(false);
      qc.invalidateQueries({ queryKey: ['accounting-entries'] });
      qc.invalidateQueries({ queryKey: ['accounting-entry', id] });
      navigate(`/accounting/entries/${rev.id}`);
    },
  });

  if (!isNew && entryQ.isLoading) return <LoadingBlock />;
  if (!isNew && entryQ.isError) return <ErrorBanner message={queryErrorMessage(entryQ.error)} />;
  if (!isNew && !entryQ.data) return <EmptyState title="Lançamento não encontrado" />;

  const entry = entryQ.data;
  const readOnly = Boolean(!isNew && entry && entry.status !== 'DRAFT');

  return (
    <div>
      <PageHeader
        eyebrow="Escrituração Contábil"
        title={isNew ? 'Novo Lançamento Contábil' : `Lançamento ${entry!.number}`}
        description={
          readOnly
            ? 'Lançamento contabilizado/estornado imutável. Para correções, utilize estorno rastreável.'
            : 'Monte as partidas dobradas (débito e crédito) com validação em tempo real antes da contabilização.'
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {isNew ? (
              <CompanySelector companies={companies} companyId={companyId} onChange={setCompanyId} />
            ) : null}
            <Link className="btn-secondary" to="/accounting/entries">
              Voltar à Lista
            </Link>
            {!isNew &&
            entry?.status === 'POSTED' &&
            !entry?.reversedRecord &&
            entry?.entryOrigin !== 'REVERSAL' &&
            entry?.entryOrigin !== 'CLOSING' &&
            hasPermission('accounting.entries.reverse') ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() => setShowReverseModal(true)}
              >
                Estornar Lançamento
              </button>
            ) : null}
          </div>
        }
      />

      <ErrorBanner message={saveDraftMut.isError ? queryErrorMessage(saveDraftMut.error) : null} />
      <ErrorBanner message={postExistingMut.isError ? queryErrorMessage(postExistingMut.error) : null} />
      <ErrorBanner message={deleteDraftMut.isError ? queryErrorMessage(deleteDraftMut.error) : null} />

      {!isNew && entry ? (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <InfoCard label="Status" value={<StatusPill status={entry.status} />} />
          <InfoCard label="Origem" value={ENTRY_ORIGIN_LABELS[entry.entryOrigin] || entry.entryOrigin} />
          <InfoCard label="Período" value={`${entry.period.code} (${entry.period.status === 'OPEN' ? 'Aberto' : 'Fechado'})`} />
          <InfoCard label="Contabilizado em" value={fmtDateTime(entry.postedAt)} />
          <InfoCard
            label="Documento de Origem"
            value={
              entry.sourceDocType
                ? `${entry.sourceDocType}${entry.sourceDocNumber ? ` #${entry.sourceDocNumber}` : ''}`
                : 'Manual'
            }
          />
        </div>
      ) : null}

      {entry?.reversedRecord ? (
        <div className="mb-4 rounded-lg border border-warn/40 bg-warn/10 p-3 text-xs">
          Este lançamento estorna{' '}
          <Link to={`/accounting/entries/${entry.reversedRecord.originalEntry.id}`} className="font-semibold text-accent underline">
            {entry.reversedRecord.originalEntry.number}
          </Link>
          {' — Motivo: '}
          {entry.reversedRecord.reason}
        </div>
      ) : null}

      {entry?.reversalRecord ? (
        <div className="mb-4 rounded-lg border border-warn/40 bg-warn/10 p-3 text-xs">
          Lançamento estornado por{' '}
          <Link to={`/accounting/entries/${entry.reversalRecord.reversalEntry.id}`} className="font-semibold text-accent underline">
            {entry.reversalRecord.reversalEntry.number}
          </Link>
          {' — Motivo: '}
          {entry.reversalRecord.reason}
        </div>
      ) : null}

      {readOnly && entry ? (
        <Section title="Partidas Contábeis Registradas (Somente Leitura)">
          <div className="mb-3 rounded-lg border border-line bg-canvas-subtle p-3 text-sm">
            <div>
              <span className="font-semibold">Diário:</span> {entry.journal.code} — {entry.journal.name} ·{' '}
              <span className="font-semibold">Competência:</span> {fmtDate(entry.competenceDate)} ·{' '}
              <span className="font-semibold">Documento:</span> {fmtDate(entry.documentDate)}
            </div>
            <div className="mt-1 text-ink-muted">
              <span className="font-semibold text-ink">Histórico:</span> {entry.memo}
            </div>
          </div>

          <div className="table-shell overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-canvas-subtle text-xs text-ink-muted">
                  <th className="px-4 py-2">#</th>
                  <th className="px-4 py-2">Conta Contábil</th>
                  <th className="px-4 py-2">Centro de Custo / Projeto</th>
                  <th className="px-4 py-2">Histórico</th>
                  <th className="px-4 py-2 text-right">Débito</th>
                  <th className="px-4 py-2 text-right">Crédito</th>
                </tr>
              </thead>
              <tbody>
                {entry.lines.map((l) => (
                  <tr key={l.id} className="border-b border-line/60">
                    <td className="px-4 py-2 text-xs text-ink-faint">{l.lineNumber}</td>
                    <td className="px-4 py-2 text-xs">
                      <Link to={`/accounting/accounts/${l.account.id}`} className="font-mono text-accent hover:underline">
                        {l.account.code}
                      </Link>{' '}
                      — {l.account.name}
                    </td>
                    <td className="px-4 py-2 text-xs text-ink-muted">
                      {l.costCenter ? `${l.costCenter.code} ${l.costCenter.name}` : l.project ? `${l.project.number} ${l.project.name}` : '—'}
                    </td>
                    <td className="px-4 py-2 text-xs text-ink-muted">{l.memo || '—'}</td>
                    <td className="px-4 py-2 text-right font-mono text-xs">
                      {l.nature === 'DEBIT' ? fmtMoney(l.amount) : '—'}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-xs">
                      {l.nature === 'CREDIT' ? fmtMoney(l.amount) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-canvas-subtle font-semibold text-xs">
                  <td colSpan={4} className="px-4 py-2 text-right">
                    Totais do Lançamento
                  </td>
                  <td className="px-4 py-2 text-right font-mono">{fmtMoney(entry.totalDebit)}</td>
                  <td className="px-4 py-2 text-right font-mono">{fmtMoney(entry.totalCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Section>
      ) : (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveDraftMut.mutate(false);
          }}
          className="space-y-5"
        >
          <div className="card-panel grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="label" htmlFor="lct-journal">Diário Contábil</label>
              <Select
                id="lct-journal"
                ariaLabel="Diário Contábil"
                loading={journalsQ.isLoading}
                value={journalId}
                onChange={setJournalId}
                options={[
                  { value: '', label: 'Selecione...' },
                  ...(journalsQ.data || [])
                    .filter((j) => j.status === 'ACTIVE')
                    .map((j) => ({ value: j.id, label: `${j.code} — ${j.name}` })),
                ]}
              />
            </div>
            <div>
              <label className="label">Data do Documento</label>
              <input
                type="date"
                className="input"
                required
                value={documentDate}
                onChange={(e) => setDocumentDate(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Data de Competência</label>
              <input
                type="date"
                className="input"
                required
                value={competenceDate}
                onChange={(e) => setCompetenceDate(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Histórico Geral</label>
              <input
                className="input"
                required
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="Ex.: Apropriação de despesa administrativa"
              />
            </div>
          </div>

          <Section
            title="Partidas (Linhas de Débito e Crédito)"
            actions={
              <button
                type="button"
                className="btn-secondary text-xs"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { accountId: '', nature: 'DEBIT', amount: '', memo: '', costCenterId: '' },
                  ])
                }
              >
                + Adicionar Linha
              </button>
            }
          >
            <div className="table-shell overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-canvas-subtle text-xs text-ink-muted">
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Conta Analítica</th>
                    <th className="px-3 py-2">Natureza</th>
                    <th className="px-3 py-2">Valor (R$)</th>
                    <th className="px-3 py-2">Centro de Custo</th>
                    <th className="px-3 py-2">Histórico Linha</th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, idx) => (
                    <tr key={idx} className="border-b border-line/60">
                      <td className="px-3 py-2 text-xs text-ink-faint">{idx + 1}</td>
                      <td className="min-w-[16rem] px-3 py-2">
                        <Select
                          size="sm"
                          ariaLabel={`Conta analítica linha ${idx + 1}`}
                          loading={accountsQ.isLoading}
                          value={line.accountId}
                          onChange={(val) =>
                            setLines((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, accountId: val } : row)),
                            )
                          }
                          options={[
                            { value: '', label: 'Selecionar conta analítica...' },
                            ...analyticalAccounts.map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` })),
                          ]}
                        />
                      </td>
                      <td className="min-w-[7.5rem] px-3 py-2">
                        <Select
                          size="sm"
                          ariaLabel={`Natureza linha ${idx + 1}`}
                          value={line.nature}
                          onChange={(val) =>
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, nature: val as 'DEBIT' | 'CREDIT' } : row,
                              ),
                            )
                          }
                          options={[
                            { value: 'DEBIT', label: 'Débito' },
                            { value: 'CREDIT', label: 'Crédito' },
                          ]}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          className="input w-32 py-1 text-right font-mono text-xs"
                          required
                          value={line.amount}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, amount: e.target.value } : row)),
                            )
                          }
                        />
                      </td>
                      <td className="min-w-[11rem] px-3 py-2">
                        <Select
                          size="sm"
                          ariaLabel={`Centro de custo linha ${idx + 1}`}
                          value={line.costCenterId}
                          onChange={(val) =>
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, costCenterId: val } : row,
                              ),
                            )
                          }
                          options={[
                            { value: '', label: 'Opcional' },
                            ...(costCentersQ.data || []).map((cc) => ({
                              value: cc.id,
                              label: `${cc.code} — ${cc.name}`,
                            })),
                          ]}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          className="input min-w-[11rem] py-1 text-xs"
                          value={line.memo}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, memo: e.target.value } : row)),
                            )
                          }
                          placeholder="Opcional"
                        />
                      </td>
                      <td className="px-3 py-2 text-right">
                        {lines.length > 2 ? (
                          <button
                            type="button"
                            className="btn-secondary px-2 py-1 text-xs text-danger"
                            onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            Remover
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <div
            className={`card-panel flex flex-wrap items-center justify-between gap-4 p-4 ${
              diffCents === 0 && totals.debitCents > 0
                ? 'border-accent/40 bg-accent/[0.06]'
                : 'border-warn/40 bg-warn/10'
            }`}
          >
            <div className="flex flex-wrap gap-6 text-sm">
              <div>
                <span className="text-ink-muted">Total Débitos: </span>
                <span className="font-mono font-semibold text-ink">
                  {fmtMoney(totals.debitCents / 100)}
                </span>
              </div>
              <div>
                <span className="text-ink-muted">Total Créditos: </span>
                <span className="font-mono font-semibold text-ink">
                  {fmtMoney(totals.creditCents / 100)}
                </span>
              </div>
              <div>
                <span className="text-ink-muted">Diferença: </span>
                <span
                  className={`font-mono font-semibold ${
                    diffCents === 0 ? 'text-accent-strong' : 'text-danger'
                  }`}
                >
                  {fmtMoney(Math.abs(diffCents) / 100)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {!isNew && entry?.status === 'DRAFT' ? (
                <button
                  type="button"
                  className="btn-secondary text-danger"
                  onClick={() => {
                    if (window.confirm('Excluir este rascunho?')) deleteDraftMut.mutate();
                  }}
                >
                  Excluir Rascunho
                </button>
              ) : null}
              <button
                type="submit"
                className="btn-secondary"
                disabled={saveDraftMut.isPending}
              >
                {saveDraftMut.isPending ? 'Salvando...' : 'Salvar Rascunho'}
              </button>
              {hasPermission('accounting.entries.post') ? (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!isBalancedPreview || saveDraftMut.isPending || postExistingMut.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Contabilizar lançamento? Após contabilizado, o registro torna-se imutável.',
                      )
                    ) {
                      if (isNew) saveDraftMut.mutate(true);
                      else postExistingMut.mutate();
                    }
                  }}
                >
                  Contabilizar
                </button>
              ) : null}
            </div>
          </div>
        </form>
      )}

      <Modal
        open={showReverseModal}
        onClose={() => setShowReverseModal(false)}
        title={`Estornar Lançamento ${entry?.number || ''}`}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            reverseMut.mutate();
          }}
          className="space-y-3"
        >
          <ErrorBanner message={reverseMut.isError ? queryErrorMessage(reverseMut.error) : null} />
          <p className="text-xs text-ink-muted">
            O estorno cria um novo lançamento inverso já contabilizado e vincula ao registro original sem destruir o histórico.
          </p>
          <div>
            <label className="label">Data de Competência do Estorno</label>
            <input
              type="date"
              className="input"
              required
              value={reverseDate}
              onChange={(e) => setReverseDate(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Motivo do Estorno</label>
            <textarea
              className="input min-h-[80px]"
              required
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Ex.: Lançamento em conta contábil incorreta"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setShowReverseModal(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={reverseMut.isPending}>
              {reverseMut.isPending ? 'Estornando...' : 'Confirmar Estorno'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
