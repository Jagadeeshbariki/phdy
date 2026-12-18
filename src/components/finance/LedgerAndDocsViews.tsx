import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collectAvailableFinancialYears,
  FinanceBundle,
  financeService,
  getFinancialYearRangeLabel,
  getIndianFinancialYear,
  getLocalDateISO,
} from '../../services/financeService';
import { getCurrentFinancialYear } from '../../../types';
import { FinanceAttachment, FinanceRole, JournalEntry } from '../../types/finance';
import { formatDateIN, formatINR } from '../../utils/financeExports';
import {
  BookOpen,
  RotateCcw,
  Plus,
  X,
  FileText,
  Image as ImageIcon,
  Eye,
  Upload,
  Globe,
  Lock,
  LockKeyhole,
} from 'lucide-react';

interface FinancialLedgerViewProps {
  bundle: FinanceBundle;
  role: FinanceRole;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export const FinancialLedgerView: React.FC<FinancialLedgerViewProps> = ({
  bundle,
  role,
  onRefresh,
  onToast,
}) => {
  const isAdmin = role === 'finance_admin';
  const fyStartMonth = Number(bundle.settings?.financial_year_start_month) || 4;
  const availableFYs = useMemo(() => collectAvailableFinancialYears(bundle), [bundle]);
  const [tab, setTab] = useState<'journal' | 'trial_balance'>('journal');
  const [selectedFY, setSelectedFY] = useState<string>('All');
  const [expandedJeId, setExpandedJeId] = useState<string | null>(null);

  const [reverseTarget, setReverseTarget] = useState<JournalEntry | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);

  const [showManualModal, setShowManualModal] = useState(false);
  const [manualType, setManualType] = useState<'opening_balance' | 'adjustment'>('opening_balance');
  const [manualDate, setManualDate] = useState(() => getLocalDateISO());
  const [manualFY, setManualFY] = useState(() => getIndianFinancialYear(getLocalDateISO(), fyStartMonth));
  const hasManualEntryFYRef = useRef(false);
  const [manualDesc, setManualDesc] = useState('');
  const [debitAcctId, setDebitAcctId] = useState('');
  const [creditAcctId, setCreditAcctId] = useState('');
  const [manualAmt, setManualAmt] = useState('');
  const [manualFundId, setManualFundId] = useState('');
  const [postingManual, setPostingManual] = useState(false);

  useEffect(() => {
    if (!hasManualEntryFYRef.current) {
      setManualFY(getIndianFinancialYear(manualDate, fyStartMonth));
    }
  }, [manualDate, fyStartMonth]);

  const filteredEntries = useMemo(() => {
    return bundle.journalEntries.filter(
      (je) => selectedFY === 'All' || je.financial_year === selectedFY
    );
  }, [bundle.journalEntries, selectedFY]);

  // Compute Trial Balance across posted/reversed lines (reversals cancel originals cleanly)
  const trialBalance = useMemo(() => {
    const map = new Map<
      string,
      { code: string; name: string; type: string; debit: number; credit: number }
    >();
    bundle.chartOfAccounts.forEach((coa) => {
      map.set(coa.id, {
        code: coa.account_code,
        name: coa.account_name,
        type: coa.account_type,
        debit: 0,
        credit: 0,
      });
    });

    filteredEntries.forEach((je) => {
      (je.lines || []).forEach((l) => {
        const entry = map.get(l.account_id);
        if (entry) {
          entry.debit += Number(l.debit_amount) || 0;
          entry.credit += Number(l.credit_amount) || 0;
        }
      });
    });

    const rows = Array.from(map.values()).filter((r) => r.debit > 0 || r.credit > 0);
    const totalDebit = rows.reduce((s, r) => s + r.debit, 0);
    const totalCredit = rows.reduce((s, r) => s + r.credit, 0);
    return { rows, totalDebit, totalCredit };
  }, [bundle.chartOfAccounts, filteredEntries]);

  const handleReverseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget || !reverseReason.trim()) {
      onToast('A mandatory audit reason is required to reverse a posted journal entry.', true);
      return;
    }
    setReversing(true);
    try {
      await financeService.reverseJournalEntry(reverseTarget.id, reverseReason.trim());
      setReverseTarget(null);
      setReverseReason('');
      await onRefresh();
      onToast('Reversal journal entry posted cleanly.');
    } catch (err: any) {
      onToast(err?.message || 'Unable to post reversal.', true);
    } finally {
      setReversing(false);
    }
  };

  const handlePostManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!debitAcctId || !creditAcctId || debitAcctId === creditAcctId || Number(manualAmt) <= 0) {
      onToast('Select two distinct accounts and enter a positive amount.', true);
      return;
    }
    setPostingManual(true);
    try {
      await financeService.postManualJournal({
        source_type: manualType,
        entry_date: manualDate,
        financial_year: manualFY,
        description: manualDesc.trim(),
        debit_account_id: debitAcctId,
        credit_account_id: creditAcctId,
        amount: Number(manualAmt),
        fund_id: manualFundId || null,
      });
      setShowManualModal(false);
      setManualDesc('');
      setManualAmt('');
      await onRefresh();
      onToast('Balanced double-entry journal posted.');
    } catch (err: any) {
      onToast(err?.message || 'Failed to post manual journal.', true);
    } finally {
      setPostingManual(false);
    }
  };

  const handleCloseFY = async () => {
    const activeFY = bundle.settings?.active_financial_year || getCurrentFinancialYear(fyStartMonth);
    setPostingManual(true);
    try {
      await financeService.closeFinancialYear(activeFY);
      await onRefresh();
      onToast(`Financial Year ${activeFY} closed and locked.`);
    } catch (err: any) {
      onToast(err?.message || 'Unable to close financial year.', true);
    } finally {
      setPostingManual(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Double-Entry Financial Ledger</h2>
          <p className="text-sm text-slate-600">
            Immutable posted journal entries. Corrections must be posted via official reversals or adjustment entries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedFY}
            onChange={(e) => setSelectedFY(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
          >
            <option value="All">All Financial Years</option>
            {availableFYs.map((fy) => (
              <option key={fy} value={fy}>
                FY {fy}
              </option>
            ))}
          </select>

          {isAdmin && (
            <>
              <button
                onClick={() => setShowManualModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Post Opening / Adjustment
              </button>
              <button
                onClick={handleCloseFY}
                disabled={postingManual}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <LockKeyhole className="h-3.5 w-3.5" />
                Close Active FY
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setTab('journal')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
            tab === 'journal' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Journal Register ({filteredEntries.length})
        </button>
        <button
          onClick={() => setTab('trial_balance')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
            tab === 'trial_balance' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Trial Balance (Debits = Credits)
        </button>
      </div>

      {tab === 'journal' ? (
        <div className="space-y-3">
          {filteredEntries.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
              <BookOpen className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700">No posted journal entries yet.</p>
            </div>
          ) : (
            filteredEntries.map((je) => {
              const totalDr = (je.lines || []).reduce((s, l) => s + l.debit_amount, 0);
              const totalCr = (je.lines || []).reduce((s, l) => s + l.credit_amount, 0);
              const expanded = expandedJeId === je.id;

              return (
                <div key={je.id} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div
                    onClick={() => setExpandedJeId(expanded ? null : je.id)}
                    className="cursor-pointer p-4 hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-800">{je.entry_number}</span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 uppercase">
                          {je.source_type.replace('_', ' ')}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                            je.status === 'posted' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {je.status}
                        </span>
                        <span className="text-xs text-slate-500">{formatDateIN(je.entry_date)}</span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-slate-900">{je.description}</p>
                      {je.reversal_reason && (
                        <p className="mt-0.5 text-xs text-amber-700">Reversal reason: {je.reversal_reason}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <span className="block text-[11px] text-slate-500">Balanced Amount</span>
                        <span className="text-sm font-bold text-slate-900 tabular-nums">{formatINR(totalDr)}</span>
                      </div>
                      {isAdmin && je.status === 'posted' && je.source_type !== 'reversal' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReverseTarget(je);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reverse
                        </button>
                      )}
                    </div>
                  </div>

                  {expanded && (
                    <div className="border-t border-slate-200 bg-slate-50 p-3 sm:p-4 overflow-x-auto">
                      <table className="min-w-full text-left text-xs bg-white rounded-lg border border-slate-200 overflow-hidden">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Account Code</th>
                            <th className="px-3 py-2 font-semibold">Account Name</th>
                            <th className="px-3 py-2 font-semibold">Fund</th>
                            <th className="px-3 py-2 font-semibold text-right">Debit (₹)</th>
                            <th className="px-3 py-2 font-semibold text-right">Credit (₹)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(je.lines || []).map((l) => (
                            <tr key={l.id}>
                              <td className="px-3 py-2 font-mono text-slate-600">{l.account_code}</td>
                              <td className="px-3 py-2 font-medium text-slate-900">{l.account_name}</td>
                              <td className="px-3 py-2 text-slate-600">{l.fund_name || '—'}</td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                {l.debit_amount > 0 ? formatINR(l.debit_amount) : '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                {l.credit_amount > 0 ? formatINR(l.credit_amount) : '—'}
                              </td>
                            </tr>
                          ))}
                          <tr className="bg-slate-50 font-bold">
                            <td colSpan={3} className="px-3 py-2 text-right text-slate-700">
                              Entry Totals
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">{formatINR(totalDr)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{formatINR(totalCr)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Code</th>
                  <th className="px-4 py-3 font-semibold">Account Name</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                  <th className="px-4 py-3 font-semibold text-right">Total Debit</th>
                  <th className="px-4 py-3 font-semibold text-right">Total Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trialBalance.rows.map((r) => (
                  <tr key={r.code} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono text-slate-600">{r.code}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{r.name}</td>
                    <td className="px-4 py-2.5 uppercase text-slate-600">{r.type}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(r.debit)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(r.credit)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-900 text-white font-bold">
                  <td colSpan={3} className="px-4 py-3 text-right">
                    Grand Trial Balance Totals
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(trialBalance.totalDebit)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(trialBalance.totalCredit)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Reversal Modal */}
      {reverseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl bg-white p-4 sm:p-6 shadow-xl border border-slate-200">
            <h3 className="text-lg font-bold text-slate-900">Reverse Posted Journal Entry</h3>
            <p className="mt-1 text-xs text-slate-600">
              Original entry <span className="font-mono font-semibold">{reverseTarget.entry_number}</span> will remain
              in the immutable audit ledger with a matching contra-reversal entry.
            </p>
            <form onSubmit={handleReverseSubmit} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Mandatory Reversal Reason *</label>
                <textarea
                  required
                  rows={3}
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="Explain why this entry is being reversed..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReverseTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 min-h-[42px] text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reversing}
                  className="rounded-lg bg-amber-600 px-4 py-2 min-h-[42px] text-xs font-semibold text-white hover:bg-amber-700"
                >
                  {reversing ? 'Posting Reversal...' : 'Confirm Reversal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Opening Balance / Adjustment Modal */}
      {showManualModal && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white p-4 sm:p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-lg font-bold text-slate-900">Post Opening Balance / Adjustment</h3>
              <button onClick={() => setShowManualModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handlePostManual} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Entry Type</label>
                  <select
                    value={manualType}
                    onChange={(e) => setManualType(e.target.value as 'opening_balance' | 'adjustment')}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="opening_balance">Opening Balance</option>
                    <option value="adjustment">Adjustment</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Entry Date</label>
                  <input
                    type="date"
                    required
                    value={manualDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setManualDate(nextDate);
                      hasManualEntryFYRef.current = false;
                      if (nextDate) {
                        setManualFY(getIndianFinancialYear(nextDate, fyStartMonth));
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Financial Year</label>
                  <input
                    required
                    value={manualFY}
                    onChange={(e) => {
                      hasManualEntryFYRef.current = true;
                      setManualFY(e.target.value);
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <p className="mt-1 text-[11px] font-semibold text-orange-700">
                    Derived from Entry Date: FY {getIndianFinancialYear(manualDate, fyStartMonth)} ({getFinancialYearRangeLabel(getIndianFinancialYear(manualDate, fyStartMonth), fyStartMonth)})
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Amount (₹) *</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={manualAmt}
                    onChange={(e) => setManualAmt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Debit Account *</label>
                <select
                  required
                  value={debitAcctId}
                  onChange={(e) => setDebitAcctId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select Debit Account...</option>
                  {bundle.chartOfAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_code} — {a.account_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Credit Account *</label>
                <select
                  required
                  value={creditAcctId}
                  onChange={(e) => setCreditAcctId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select Credit Account...</option>
                  {bundle.chartOfAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.account_code} — {a.account_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Fund Tag (Optional)</label>
                <select
                  value={manualFundId}
                  onChange={(e) => setManualFundId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">None</option>
                  {bundle.funds.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Narration / Description *</label>
                <input
                  required
                  value={manualDesc}
                  onChange={(e) => setManualDesc(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={postingManual}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  {postingManual ? 'Posting...' : 'Post Balanced Journal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

interface BillsAndReceiptsViewProps {
  bundle: FinanceBundle;
  role: FinanceRole;
  userId: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export const BillsAndReceiptsView: React.FC<BillsAndReceiptsViewProps> = ({
  bundle,
  role,
  userId,
  onRefresh,
  onToast,
}) => {
  const isStaff = role === 'finance_admin' || role === 'financial_officer';
  const [filterKind, setFilterKind] = useState<string>('All');
  const [previewDoc, setPreviewDoc] = useState<{ att: FinanceAttachment; url: string } | null>(null);
  const [loadingUrlId, setLoadingUrlId] = useState<string | null>(null);

  const [showUpload, setShowUpload] = useState(false);
  const [entityType, setEntityType] = useState<FinanceAttachment['entity_type']>('expense');
  const [entityId, setEntityId] = useState('');
  const [docKind, setDocKind] = useState<FinanceAttachment['document_kind']>('bill');
  const [isPublished, setIsPublished] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const visibleDocs = useMemo(() => {
    return bundle.attachments.filter((a) => {
      if (!isStaff && (!a.is_published || a.is_confidential)) return false;
      if (filterKind !== 'All' && a.document_kind !== filterKind) return false;
      return true;
    });
  }, [bundle.attachments, isStaff, filterKind]);

  const handleOpenPreview = async (att: FinanceAttachment) => {
    setLoadingUrlId(att.id);
    try {
      const url = await financeService.getSignedAttachmentUrl(att);
      setPreviewDoc({ att, url });
    } catch (err: any) {
      onToast(err?.message || 'Unable to unlock private document.', true);
    } finally {
      setLoadingUrlId(null);
    }
  };

  const handleTogglePublish = async (att: FinanceAttachment) => {
    try {
      await financeService.toggleAttachmentVisibility(att.id, { is_published: !att.is_published });
      await onRefresh();
      onToast(!att.is_published ? 'Published for member transparency.' : 'Unpublished from member view.');
    } catch (err: any) {
      onToast(err?.message || 'Failed to update visibility.', true);
    }
  };

  const entityOptions = useMemo(() => {
    if (entityType === 'expense') {
      return bundle.expenseTransactions.map((e) => ({
        id: e.id,
        label: `${e.expense_number} — ${e.vendor_name} (${formatINR(e.amount_paid ?? e.amount_requested)})`,
      }));
    }
    if (entityType === 'income') {
      return bundle.incomeTransactions.map((i) => ({
        id: i.id,
        label: `${i.receipt_number} — ${i.payer_display_name} (${formatINR(i.amount)})`,
      }));
    }
    return bundle.projects.map((p) => ({
      id: p.id,
      label: `${p.project_code} — ${p.name}`,
    }));
  }, [entityType, bundle]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !entityId) {
      onToast('Select a linked record and PDF/JPG/PNG file.', true);
      return;
    }
    setUploading(true);
    try {
      await financeService.uploadPrivateAttachment({
        file,
        entityType,
        entityId,
        documentKind: docKind,
        isPublished,
        isConfidential: false,
        userId,
      });
      setShowUpload(false);
      setFile(null);
      setEntityId('');
      await onRefresh();
      onToast('Document uploaded securely to private vault.');
    } catch (err: any) {
      onToast(err?.message || 'Upload failed.', true);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Bills, Vouchers & Receipts Vault</h2>
          <p className="text-sm text-slate-600">
            Encrypted private storage served via short-lived signed URLs for verified PHDY stakeholders.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={filterKind}
            onChange={(e) => setFilterKind(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
          >
            <option value="All">All Document Types</option>
            <option value="bill">Vendor Bills</option>
            <option value="receipt">Income Receipts</option>
            <option value="payment_proof">Payment Proof</option>
            <option value="photo">Site Photographs</option>
            <option value="resolution">Resolutions</option>
            <option value="completion_report">Completion Reports</option>
          </select>

          {isStaff && (
            <button
              onClick={() => setShowUpload(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700"
            >
              <Upload className="h-4 w-4" />
              Upload Document
            </button>
          )}
        </div>
      </div>

      {visibleDocs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <FileText className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-700">No published supporting documents available.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleDocs.map((att) => (
            <div key={att.id} className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 uppercase">
                    {att.mime_type === 'application/pdf' ? (
                      <FileText className="h-3 w-3 text-rose-600" />
                    ) : (
                      <ImageIcon className="h-3 w-3 text-blue-600" />
                    )}
                    {att.document_kind.replace('_', ' ')}
                  </span>
                  {att.is_published ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <Globe className="h-3 w-3" /> Published
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <Lock className="h-3 w-3" /> Internal
                    </span>
                  )}
                </div>
                <p className="mt-2 text-sm font-bold text-slate-900 truncate" title={att.file_name}>
                  {att.file_name}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Linked: {att.entity_type} • {formatDateIN(att.created_at)}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                <button
                  onClick={() => handleOpenPreview(att)}
                  disabled={loadingUrlId === att.id}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Eye className="h-3.5 w-3.5" />
                  {loadingUrlId === att.id ? 'Unlocking...' : 'View Document'}
                </button>
                {isStaff && (
                  <button
                    onClick={() => handleTogglePublish(att)}
                    className="text-xs font-semibold text-orange-600 hover:underline"
                  >
                    {att.is_published ? 'Hide' : 'Publish'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Signed Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4">
          <div className="flex h-[88vh] w-full max-w-4xl flex-col rounded-xl bg-white shadow-xl border border-slate-200 overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">{previewDoc.att.file_name}</h3>
                <p className="text-[11px] text-slate-500">Time-limited authenticated signed preview (300s)</p>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                <a
                  href={previewDoc.url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 min-h-[38px] inline-flex items-center text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Open / Download
                </a>
                <button
                  onClick={() => setPreviewDoc(null)}
                  className="p-2 text-slate-400 hover:text-slate-700"
                  aria-label="Close document preview"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100 p-2 sm:p-4 overflow-auto flex items-center justify-center">
              {previewDoc.att.mime_type === 'application/pdf' ? (
                <iframe
                  title={previewDoc.att.file_name}
                  src={previewDoc.url}
                  className="h-full w-full rounded-lg border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.att.file_name}
                  className="max-h-full max-w-full rounded-lg object-contain shadow"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Upload Attachment Modal */}
      {showUpload && isStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl bg-white p-4 sm:p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-lg font-bold text-slate-900">Upload Bill / Supporting Proof</h3>
              <button onClick={() => setShowUpload(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleUpload} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Record Type</label>
                <select
                  value={entityType}
                  onChange={(e) => {
                    setEntityType(e.target.value as FinanceAttachment['entity_type']);
                    setEntityId('');
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="expense">Expenditure</option>
                  <option value="income">Income / Contribution</option>
                  <option value="project">Development Project</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Linked Record *</label>
                <select
                  required
                  value={entityId}
                  onChange={(e) => setEntityId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select linked record...</option>
                  {entityOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Document Kind</label>
                <select
                  value={docKind}
                  onChange={(e) => setDocKind(e.target.value as FinanceAttachment['document_kind'])}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="bill">Vendor Bill</option>
                  <option value="receipt">Official Receipt</option>
                  <option value="payment_proof">Payment Proof</option>
                  <option value="photo">Site Photo</option>
                  <option value="resolution">Resolution Copy</option>
                  <option value="completion_report">Completion Report</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">File (PDF, JPG, PNG) *</label>
                <input
                  type="file"
                  required
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  className="mt-1 w-full text-xs text-slate-600"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                />
                Publish to PHDY Member Transparency View
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowUpload(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  {uploading ? 'Uploading...' : 'Upload'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
