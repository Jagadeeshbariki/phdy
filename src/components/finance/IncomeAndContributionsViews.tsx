import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collectAvailableFinancialYears,
  FinanceBundle,
  financeService,
  getFinancialYearRangeLabel,
  getIndianFinancialYear,
  getLocalDateISO,
  getMonthNameFromDate,
  getMonthSequenceForFY,
  isGenericPaymentReference,
  normalizePaymentReference,
} from '../../services/financeService';
import { FinanceRole, IncomeTransaction, PaymentMode } from '../../types/finance';
import {
  downloadFinancialReportExcel,
  downloadFinancialReportPDF,
  downloadIncomeReceiptPDF,
  formatDateIN,
  formatINR,
  formatINRPlain,
} from '../../utils/financeExports';
import { Download, Eye, EyeOff, FileDown, Plus, Search, Upload, UserCheck } from 'lucide-react';
import { getCurrentFinancialYear } from '../../../types';

interface IncomeProps {
  bundle: FinanceBundle;
  role: FinanceRole;
  userId: string;
  members: Array<{ id: string; name: string; membership_number?: string; phone?: string; email?: string }>;
  onRefresh: () => Promise<void>;
}

export const IncomeAndDonationsView: React.FC<IncomeProps> = ({ bundle, role, userId, members, onRefresh }) => {
  const isStaff = role === 'finance_admin' || role === 'financial_officer';
  const fyStartMonth = Number(bundle.settings?.financial_year_start_month) || 4;
  const fyMonths = useMemo(() => getMonthSequenceForFY(fyStartMonth), [fyStartMonth]);
  const availableFYs = useMemo(() => collectAvailableFinancialYears(bundle), [bundle]);

  const [showModal, setShowModal] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [fyFilter, setFyFilter] = useState('All');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [formKey, setFormKey] = useState(0);

  const createInitialForm = () => ({
    transaction_date: getLocalDateISO(),
    fund_id: bundle.funds[1]?.id || bundle.funds[0]?.id || '',
    income_category_id: bundle.incomeCategories[0]?.id || '',
    project_id: '',
    member_id: '',
    donor_type: 'individual' as 'member' | 'individual' | 'csr' | 'government' | 'organization',
    payer_display_name: '',
    donor_phone: '',
    donor_email: '',
    donor_org: '',
    is_member_contribution: false,
    contribution_month: '',
    amount: '',
    payment_mode: 'UPI' as PaymentMode,
    payment_reference: '',
    deposit_bank_account_id: bundle.bankAccounts[0]?.id || '',
    purpose: '',
    description: '',
    is_published: true,
    submitImmediately: true,
  });

  const [form, setForm] = useState(createInitialForm);

  const resetForm = () => {
    setForm(createInitialForm());
    setAttachFile(null);
    setErrorMsg('');
    setFormKey((k) => k + 1);
  };

  const derivedFY = useMemo(
    () => getIndianFinancialYear(form.transaction_date, fyStartMonth),
    [form.transaction_date, fyStartMonth]
  );
  const derivedFYRange = useMemo(
    () => getFinancialYearRangeLabel(derivedFY, fyStartMonth),
    [derivedFY, fyStartMonth]
  );
  const isClosedDerivedFY = (bundle.settings?.closed_financial_years || []).includes(derivedFY);

  const rawPaymentRef = form.payment_reference.trim();
  const isGenericRef = useMemo(() => isGenericPaymentReference(rawPaymentRef), [rawPaymentRef]);
  const normalizedPaymentRef = useMemo(() => normalizePaymentReference(rawPaymentRef), [rawPaymentRef]);

  const duplicateRefMatch = useMemo(() => {
    if (!normalizedPaymentRef) return null;
    const needle = normalizedPaymentRef.toLowerCase();
    return (
      bundle.incomeTransactions.find(
        (t) =>
          t.approval_status !== 'rejected' &&
          t.approval_status !== 'cancelled' &&
          normalizePaymentReference(t.payment_reference).toLowerCase() === needle
      ) || null
    );
  }, [bundle.incomeTransactions, normalizedPaymentRef]);

  const suggestedSplitRef = useMemo(() => {
    if (!normalizedPaymentRef || !duplicateRefMatch) return '';
    const base = normalizedPaymentRef.replace(/-\d+$/, '');
    const used = new Set(
      bundle.incomeTransactions
        .filter((t) => t.approval_status !== 'rejected' && t.approval_status !== 'cancelled')
        .map((t) => normalizePaymentReference(t.payment_reference).toLowerCase())
        .filter(Boolean)
    );
    let idx = 2;
    while (used.has(`${base}-${idx}`.toLowerCase()) && idx < 50) {
      idx += 1;
    }
    return `${base}-${idx}`;
  }, [bundle.incomeTransactions, normalizedPaymentRef, duplicateRefMatch]);

  const donorLookup = useMemo(() => {
    const m = new Map<string, typeof bundle.donors[0]>();
    bundle.donors.forEach((d) => m.set(d.id, d));
    return m;
  }, [bundle.donors]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bundle.incomeTransactions.filter((t) => {
      if (statusFilter !== 'All' && t.approval_status !== statusFilter) return false;
      if (fyFilter !== 'All' && t.financial_year !== fyFilter) return false;
      if (!q) return true;
      return (
        t.receipt_number.toLowerCase().includes(q) ||
        t.payer_display_name.toLowerCase().includes(q) ||
        t.purpose.toLowerCase().includes(q) ||
        (t.payment_reference || '').toLowerCase().includes(q) ||
        (t.fund_name || '').toLowerCase().includes(q)
      );
    });
  }, [bundle.incomeTransactions, search, statusFilter, fyFilter]);

  const pageSize = 15;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pagedRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleCreateIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (isClosedDerivedFY) {
      setErrorMsg(`Financial Year ${derivedFY} is closed. Choose a Date Received in an open financial year.`);
      return;
    }
    if (duplicateRefMatch) {
      setErrorMsg(
        `Duplicate payment reference detected (already recorded on Receipt ${duplicateRefMatch.receipt_number} for ${duplicateRefMatch.payer_display_name}, ${formatINR(duplicateRefMatch.amount)} on ${formatDateIN(duplicateRefMatch.transaction_date)}). Leave UTR blank for Cash/no UTR or use a unique suffix like ${suggestedSplitRef}.`
      );
      return;
    }
    setBusy(true);
    try {
      const amt = Number(form.amount);
      if (!amt || amt <= 0) throw new Error('Amount must be greater than ₹0.');
      await financeService.createIncomeEntry({
        ...form,
        payment_reference: normalizedPaymentRef,
        project_id: form.project_id || null,
        member_id: form.member_id || null,
        income_category_id: form.income_category_id || null,
        deposit_bank_account_id: form.deposit_bank_account_id || null,
        contribution_month: form.contribution_month || null,
        amount: amt,
        userId,
        attachmentFile: attachFile,
        fyStartMonth,
      });
      if (fyFilter !== 'All' && fyFilter !== derivedFY) {
        setFyFilter(derivedFY);
        setPage(1);
      }
      resetForm();
      setShowModal(false);
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save income record.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Income &amp; Donations Register</h2>
          <p className="text-xs text-slate-500">
            Auto-numbered receipts (PHDY/INC/YYYY/NNN), duplicate UTR prevention, and downloadable PDF receipts.
          </p>
        </div>

        {isStaff && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setShowModal(true);
            }}
            className="w-full sm:w-auto justify-center px-4 py-2 min-h-[42px] bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Record Income / Donation</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5 sm:gap-3">
        <div className="relative flex-1 min-w-[200px] w-full sm:w-auto">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search receipt #, payer, purpose, UTR..."
            className="w-full pl-9 pr-3 py-2 min-h-[40px] text-xs bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>
        <select
          value={fyFilter}
          onChange={(e) => {
            setFyFilter(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-auto px-3 py-2 min-h-[40px] text-xs bg-slate-50 border border-slate-200 rounded-lg"
        >
          <option value="All">All Financial Years</option>
          {availableFYs.map((fyItem) => (
            <option key={fyItem} value={fyItem}>
              FY {fyItem}
            </option>
          ))}
        </select>
        {isStaff && (
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full sm:w-auto px-3 py-2 min-h-[40px] text-xs bg-slate-50 border border-slate-200 rounded-lg"
          >
            <option value="All">All Statuses</option>
            <option value="posted">Posted</option>
            <option value="submitted">Submitted</option>
            <option value="under_review">Under Review</option>
            <option value="returned">Returned</option>
            <option value="rejected">Rejected</option>
          </select>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
          {errorMsg}
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Receipt # &amp; Date</th>
                <th className="py-3 px-4">Donor / Member</th>
                <th className="py-3 px-4">Fund &amp; Category</th>
                <th className="py-3 px-4">Purpose &amp; Mode</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Receipt / Visibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {pagedRows.map((row) => {
                const donor = row.donor_id ? donorLookup.get(row.donor_id) : undefined;
                const displayName =
                  !isStaff && donor?.is_confidential && !row.is_member_contribution
                    ? 'Verified Community Donor'
                    : row.payer_display_name;
                return (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900">{row.receipt_number}</div>
                      <div className="text-[11px] text-slate-500">
                        {formatDateIN(row.transaction_date)} · FY {row.financial_year}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{displayName}</div>
                      {isStaff && donor?.phone && (
                        <div className="text-[11px] text-slate-500 font-mono">{donor.phone}</div>
                      )}
                      {row.contribution_month && (
                        <div className="text-[11px] text-slate-500">Month: {row.contribution_month}</div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800">{row.fund_name || '—'}</div>
                      <div className="text-[11px] text-slate-500">{row.income_category_name || 'General'}</div>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="text-slate-800">{row.purpose}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {row.payment_mode}
                        {isStaff && row.payment_reference ? ` · Ref: ${row.payment_reference}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {formatINR(row.amount)}
                    </td>
                    <td className="py-3 px-4 capitalize font-semibold text-slate-700">{row.approval_status}</td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        {row.approval_status === 'posted' && (
                          <button
                            type="button"
                            onClick={() => downloadIncomeReceiptPDF(row, bundle.settings?.organization_name)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded text-[11px] font-semibold inline-flex items-center gap-1"
                            title="Download PDF Receipt"
                          >
                            <FileDown className="w-3.5 h-3.5 text-orange-600" />
                            <span>PDF</span>
                          </button>
                        )}
                        {isStaff && (
                          <button
                            type="button"
                            onClick={async () => {
                              setErrorMsg('');
                              try {
                                await financeService.togglePublishedTransaction('income', row.id, !row.is_published);
                                await onRefresh();
                              } catch (err: any) {
                                setErrorMsg(err?.message || 'Unable to update visibility.');
                              }
                            }}
                            className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600"
                            title={row.is_published ? 'Published to Members (Click to hide)' : 'Private (Click to publish)'}
                          >
                            {row.is_published ? <Eye className="w-3.5 h-3.5 text-emerald-600" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {pagedRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    No income or donation records match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Showing {pagedRows.length} of {filtered.length} entries
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1.5 min-h-[38px] border border-slate-200 rounded-lg disabled:opacity-40"
            >
              Prev
            </button>
            <span className="font-mono">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 min-h-[38px] border border-slate-200 rounded-lg disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Add Income Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h3 className="text-base font-bold text-slate-900">Record Income / Donation</h3>
              <span className="text-[11px] sm:text-xs font-mono text-slate-500">
                Auto Receipt: {(bundle.settings?.receipt_prefix || 'PHDY/INC')}/{derivedFY}/NNN
              </span>
            </div>

            {errorMsg && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium space-y-2">
                <p>{errorMsg}</p>
                {errorMsg.toLowerCase().includes('duplicate payment reference') && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setForm((prev) => ({ ...prev, payment_reference: '' }));
                        setErrorMsg('');
                      }}
                      className="px-2.5 py-1 rounded bg-white border border-rose-300 text-rose-700 font-semibold hover:bg-rose-100"
                    >
                      Clear UTR / Reference
                    </button>
                    {suggestedSplitRef && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm((prev) => ({ ...prev, payment_reference: suggestedSplitRef }));
                          setErrorMsg('');
                        }}
                        className="px-2.5 py-1 rounded bg-rose-700 text-white font-semibold hover:bg-rose-800"
                      >
                        Use {suggestedSplitRef}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <form key={formKey} onSubmit={handleCreateIncome} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-2 font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.is_member_contribution}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setForm({
                        ...form,
                        is_member_contribution: checked,
                        donor_type: checked ? 'member' : 'individual',
                        member_id: checked ? form.member_id : '',
                      });
                    }}
                  />
                  <span>Member Contribution</span>
                </label>

                {form.is_member_contribution && (
                  <select
                    value={form.member_id}
                    onChange={(e) => {
                      const m = members.find((x) => x.id === e.target.value);
                      setForm({
                        ...form,
                        member_id: e.target.value,
                        payer_display_name: m ? m.name : form.payer_display_name,
                      });
                    }}
                    className="px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="">Link Official PHDY Member</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} {m.membership_number ? `(${m.membership_number})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Donor / Member Name *</label>
                  <input
                    required
                    value={form.payer_display_name}
                    onChange={(e) => setForm({ ...form, payer_display_name: e.target.value })}
                    placeholder="Full name"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Date Received *</label>
                  <input
                    required
                    type="date"
                    value={form.transaction_date}
                    onChange={(e) => setForm({ ...form, transaction_date: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                  <div
                    className={`mt-1 text-[11px] font-semibold ${
                      isClosedDerivedFY ? 'text-rose-700' : 'text-orange-700'
                    }`}
                  >
                    Financial Year: FY {derivedFY}
                    {derivedFYRange ? ` (${derivedFYRange})` : ''}
                    {isClosedDerivedFY ? ' · Closed FY' : ''}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Fund Category *</label>
                  <select
                    required
                    value={form.fund_id}
                    onChange={(e) => setForm({ ...form, fund_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="">Select Fund</option>
                    {bundle.funds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Income Category</label>
                  <select
                    value={form.income_category_id}
                    onChange={(e) => setForm({ ...form, income_category_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="">Select Category</option>
                    {bundle.incomeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Contribution Month</label>
                  <select
                    value={form.contribution_month}
                    onChange={(e) => setForm({ ...form, contribution_month: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="">
                      Auto ({getMonthNameFromDate(form.transaction_date) || 'From Date Received'})
                    </option>
                    {fyMonths.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Amount (₹) *</label>
                  <input
                    required
                    type="number"
                    min="1"
                    step="0.01"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Payment Mode *</label>
                  <select
                    value={form.payment_mode}
                    onChange={(e) => {
                      const nextMode = e.target.value as PaymentMode;
                      setErrorMsg('');
                      setForm({ ...form, payment_mode: nextMode });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">UTR / Bank Reference (Optional)</label>
                  <input
                    autoComplete="off"
                    value={form.payment_reference}
                    onChange={(e) => {
                      if (errorMsg.toLowerCase().includes('duplicate payment reference')) setErrorMsg('');
                      setForm({ ...form, payment_reference: e.target.value });
                    }}
                    placeholder={form.payment_mode === 'Cash' ? 'Leave blank for Cash' : 'Leave blank if no UTR'}
                    className={`w-full px-3 py-2 border rounded-lg font-mono ${
                      duplicateRefMatch ? 'border-amber-400 bg-amber-50' : 'border-slate-300'
                    }`}
                  />
                  {isGenericRef && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Generic label &ldquo;{rawPaymentRef}&rdquo; will be saved blank so future receipts aren&apos;t blocked.
                    </p>
                  )}
                  {!isGenericRef && form.payment_mode === 'Cash' && !rawPaymentRef && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Optional for Cash — leave blank if there is no unique receipt number.
                    </p>
                  )}
                  {duplicateRefMatch && (
                    <div className="mt-1.5 p-2 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-900 space-y-1.5">
                      <p className="font-semibold">
                        Already used on Receipt {duplicateRefMatch.receipt_number} ({duplicateRefMatch.payer_display_name},{' '}
                        {formatINR(duplicateRefMatch.amount)} on {formatDateIN(duplicateRefMatch.transaction_date)}).
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setForm((prev) => ({ ...prev, payment_reference: '' }));
                            setErrorMsg('');
                          }}
                          className="px-2 py-0.5 rounded bg-white border border-amber-300 font-semibold hover:bg-amber-100"
                        >
                          Clear Reference
                        </button>
                        {suggestedSplitRef && (
                          <button
                            type="button"
                            onClick={() => {
                              setForm((prev) => ({ ...prev, payment_reference: suggestedSplitRef }));
                              setErrorMsg('');
                            }}
                            className="px-2 py-0.5 rounded bg-amber-700 text-white font-semibold hover:bg-amber-800"
                          >
                            Use {suggestedSplitRef}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Deposit Bank / Cash Box</label>
                  <select
                    value={form.deposit_bank_account_id}
                    onChange={(e) => setForm({ ...form, deposit_bank_account_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="">Default Account</option>
                    {bundle.bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.account_label} ({b.account_number_masked})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Linked Project (Optional)</label>
                  <select
                    value={form.project_id}
                    onChange={(e) => setForm({ ...form, project_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="">General Fund</option>
                    {bundle.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!form.is_member_contribution && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <input
                    placeholder="Donor Phone (Private)"
                    value={form.donor_phone}
                    onChange={(e) => setForm({ ...form, donor_phone: e.target.value })}
                    className="px-3 py-1.5 border border-slate-300 rounded bg-white"
                  />
                  <input
                    placeholder="Donor Email (Private)"
                    value={form.donor_email}
                    onChange={(e) => setForm({ ...form, donor_email: e.target.value })}
                    className="px-3 py-1.5 border border-slate-300 rounded bg-white"
                  />
                  <input
                    placeholder="Organization (If CSR)"
                    value={form.donor_org}
                    onChange={(e) => setForm({ ...form, donor_org: e.target.value })}
                    className="px-3 py-1.5 border border-slate-300 rounded bg-white"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-600 mb-1">Purpose *</label>
                <input
                  required
                  value={form.purpose}
                  onChange={(e) => setForm({ ...form, purpose: e.target.value })}
                  placeholder="Purpose of contribution or donation"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-1">Supporting Document (PDF / JPG / PNG)</label>
                <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50">
                  <Upload className="w-4 h-4 text-slate-500" />
                  <span>{attachFile ? attachFile.name : 'Choose receipt screenshot or cheque copy'}</span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => setAttachFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 font-medium text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={form.is_published}
                  onChange={(e) => setForm({ ...form, is_published: e.target.checked })}
                />
                <span>Publish amount &amp; purpose to Member Transparency Dashboard upon approval</span>
              </label>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setShowModal(false);
                  }}
                  className="px-4 py-2 min-h-[42px] border border-slate-300 rounded-lg font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || isClosedDerivedFY}
                  className="px-4 py-2 min-h-[42px] bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white rounded-lg font-semibold"
                >
                  {busy ? 'Submitting...' : 'Submit for Approval'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

interface ContribProps {
  bundle: FinanceBundle;
  members: Array<{ id: string; name: string; membership_number?: string; role?: string }>;
}

export const MembershipContributionsView: React.FC<ContribProps> = ({ bundle, members }) => {
  const fyStartMonth = Number(bundle.settings?.financial_year_start_month) || 4;
  const availableFYs = useMemo(() => collectAvailableFinancialYears(bundle), [bundle]);
  const [fy, setFy] = useState<string>(
    bundle.settings?.active_financial_year || getCurrentFinancialYear(fyStartMonth)
  );
  const hasManualFyRef = useRef(false);
  useEffect(() => {
    if (!hasManualFyRef.current && bundle.settings?.active_financial_year) {
      setFy(bundle.settings.active_financial_year);
    }
  }, [bundle.settings?.active_financial_year]);
  const [search, setSearch] = useState('');
  const [selectedMemberKey, setSelectedMemberKey] = useState<string | null>(null);

  const policy = bundle.settings?.contribution_policy || 'voluntary';
  const configuredMonthly = Number(bundle.settings?.default_monthly_contribution) || 0;
  const expectedAnnual =
    policy === 'mandatory' && configuredMonthly > 0
      ? configuredMonthly * 12
      : policy === 'fixed_optional_waiver' && configuredMonthly > 0
      ? configuredMonthly * 12
      : 0;

  const memberRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        membershipNumber: string;
        actual: number;
        txns: IncomeTransaction[];
        monthsPaid: Set<string>;
      }
    >();

    const idToKey = new Map<string, string>();

    members.forEach((m) => {
      const key = m.id || m.name.trim().toLowerCase();
      if (m.id) idToKey.set(m.id, key);
      map.set(key, {
        key,
        name: m.name,
        membershipNumber: m.membership_number || '',
        actual: 0,
        txns: [],
        monthsPaid: new Set(),
      });
    });

    bundle.incomeTransactions
      .filter((t) => t.approval_status === 'posted' && t.is_member_contribution)
      .filter((t) => fy === 'All' || t.financial_year === fy)
      .forEach((t) => {
        const nameLower = t.payer_display_name.trim().toLowerCase();
        let key = t.member_id ? idToKey.get(t.member_id) : undefined;
        if (!key) {
          for (const [k, v] of map.entries()) {
            if (v.name.trim().toLowerCase() === nameLower) {
              key = k;
              break;
            }
          }
        }
        if (!key) {
          key = t.member_id || nameLower;
        }
        if (!map.has(key)) {
          map.set(key, {
            key,
            name: t.payer_display_name,
            membershipNumber: '',
            actual: 0,
            txns: [],
            monthsPaid: new Set(),
          });
        }
        const rec = map.get(key)!;
        rec.actual += t.amount;
        rec.txns.push(t);
        if (t.contribution_month) rec.monthsPaid.add(t.contribution_month);
      });

    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.membershipNumber.toLowerCase().includes(q))
      .sort((a, b) => b.actual - a.actual);
  }, [bundle.incomeTransactions, members, fy, search]);

  const activeMemberDetail = useMemo(
    () => (selectedMemberKey ? memberRows.find((r) => r.key === selectedMemberKey) || null : null),
    [memberRows, selectedMemberKey]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Membership Contributions</h2>
          <p className="text-xs text-slate-500">
            Policy:{' '}
            <span className="font-semibold text-slate-800">
              {policy === 'voluntary'
                ? 'Voluntary Contributions (No automatic debt for unpaid months)'
                : policy === 'fixed_optional_waiver'
                ? `Suggested ${formatINR(configuredMonthly)}/month (Optional / Waivable)`
                : `Mandatory Policy: ${formatINR(configuredMonthly)}/month`}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            value={fy}
            onChange={(e) => {
              hasManualFyRef.current = true;
              setFy(e.target.value);
            }}
            className="flex-1 sm:flex-none px-3 py-2 min-h-[40px] text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="All">All Financial Years</option>
            {availableFYs.map((fyItem) => (
              <option key={fyItem} value={fyItem}>
                FY {fyItem}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() =>
              downloadFinancialReportPDF({
                title: `Membership Contribution Report (FY ${fy})`,
                subtitle: `Policy: ${policy.toUpperCase()}`,
                columns: ['Member Name', 'Member ID', 'Expected (Rs.)', 'Actual Received (Rs.)', 'Pending (Rs.)', 'Status'],
                rows: memberRows.map((m) => {
                  const pending = policy === 'mandatory' ? Math.max(0, expectedAnnual - m.actual) : 0;
                  const status =
                    m.actual > 0 ? 'Contributed' : policy === 'mandatory' ? 'Pending' : 'Voluntary / Exempt';
                  return [
                    m.name,
                    m.membershipNumber || '—',
                    formatINRPlain(expectedAnnual),
                    formatINRPlain(m.actual),
                    formatINRPlain(pending),
                    status,
                  ];
                }),
                filename: `PHDY_Member_Contributions_${fy}.pdf`,
              })
            }
            className="px-3 py-2 min-h-[40px] bg-slate-900 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Annual PDF</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadFinancialReportExcel({
                sheetName: 'Member Contributions',
                columns: ['Member Name', 'Member ID', 'Expected (INR)', 'Actual Received (INR)', 'Pending (INR)', 'Status'],
                rows: memberRows.map((m) => {
                  const pending = policy === 'mandatory' ? Math.max(0, expectedAnnual - m.actual) : 0;
                  const status =
                    m.actual > 0 ? 'Contributed' : policy === 'mandatory' ? 'Pending' : 'Voluntary / Exempt';
                  return [m.name, m.membershipNumber || '—', expectedAnnual, m.actual, pending, status];
                }),
                filename: `PHDY_Member_Contributions_${fy}.xlsx`,
              })
            }
            className="px-3 py-2 min-h-[40px] bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3">
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter member name or membership number..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4 text-right">Expected</th>
                <th className="py-3 px-4 text-right">Actual Received</th>
                <th className="py-3 px-4 text-right">Pending</th>
                <th className="py-3 px-4">Months Recorded</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">History &amp; Receipts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {memberRows.map((m) => {
                const pending = policy === 'mandatory' ? Math.max(0, expectedAnnual - m.actual) : 0;
                const statusLabel =
                  m.actual > 0 ? 'Contributed' : policy === 'mandatory' ? 'Due' : 'Optional / No Debt';
                return (
                  <tr key={m.key} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{m.name}</div>
                      {m.membershipNumber && (
                        <div className="text-[11px] font-mono text-slate-500">{m.membershipNumber}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatINR(expectedAnnual)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {formatINR(m.actual)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatINR(pending)}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {m.monthsPaid.size > 0 ? `${m.monthsPaid.size} months` : `${m.txns.length} entries`}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-700">{statusLabel}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedMemberKey(m.key)}
                        className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded font-semibold inline-flex items-center gap-1"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>View ({m.txns.length})</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Member Contribution History & Receipt Modal */}
      {activeMemberDetail && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full max-h-[85vh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 truncate">{activeMemberDetail.name}</h3>
                <p className="text-xs text-slate-500">
                  Total Received ({fy}): {formatINR(activeMemberDetail.actual)} · {activeMemberDetail.txns.length} Receipts
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMemberKey(null)}
                className="px-3 py-1.5 min-h-[38px] border border-slate-300 rounded-lg text-xs font-semibold shrink-0"
              >
                Close
              </button>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              {activeMemberDetail.txns.map((tx) => (
                <div key={tx.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-mono font-semibold text-slate-900">
                      {tx.receipt_number} · {formatDateIN(tx.transaction_date)} · FY {tx.financial_year}
                      {tx.contribution_month ? ` (${tx.contribution_month})` : ''}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {tx.purpose} · {tx.payment_mode}
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3">
                    <span className="font-mono tabular-nums font-bold text-emerald-700">{formatINR(tx.amount)}</span>
                    <button
                      type="button"
                      onClick={() => downloadIncomeReceiptPDF(tx, bundle.settings?.organization_name)}
                      className="px-3 py-1.5 min-h-[36px] bg-orange-50 hover:bg-orange-100 text-orange-700 rounded-lg font-semibold"
                    >
                      Receipt PDF
                    </button>
                  </div>
                </div>
              ))}
              {activeMemberDetail.txns.length === 0 && (
                <p className="py-8 text-center text-slate-400">No contributions logged for this period.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
