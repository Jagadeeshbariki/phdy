import React, { useMemo, useState } from 'react';
import { FinanceBundle, financeService } from '../../services/financeService';
import { ExpenseTransaction, FinanceRole, PaymentMode } from '../../types/finance';
import { formatDateIN, formatINR } from '../../utils/financeExports';
import { PHDYResolution } from '../../../types';
import { CheckCircle2, CreditCard, Eye, EyeOff, Plus, RotateCcw, Search, Send, Upload, XCircle } from 'lucide-react';

interface ExpProps {
  bundle: FinanceBundle;
  role: FinanceRole;
  userId: string;
  resolutions: PHDYResolution[];
  onRefresh: () => Promise<void>;
}

export const ExpenditureManagementView: React.FC<ExpProps> = ({
  bundle,
  role,
  userId,
  resolutions,
  onRefresh,
}) => {
  const isStaff = role === 'finance_admin' || role === 'financial_officer';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [payingItem, setPayingItem] = useState<ExpenseTransaction | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [billFile, setBillFile] = useState<File | null>(null);
  const [extraFiles, setExtraFiles] = useState<File[]>([]);

  const [form, setForm] = useState({
    expense_date: new Date().toISOString().slice(0, 10),
    project_id: '',
    fund_id: bundle.funds[1]?.id || bundle.funds[0]?.id || '',
    expense_category_id: bundle.expenseCategories[0]?.id || '',
    resolution_id: '',
    vendor_name: '',
    purpose: '',
    description: '',
    amount_requested: '',
    payment_mode: 'UPI' as PaymentMode,
    bill_number: '',
    is_published: true,
  });

  const [payForm, setPayForm] = useState({
    payment_mode: 'UPI' as PaymentMode,
    payment_reference: '',
    bank_account_id: '',
    payment_date: new Date().toISOString().slice(0, 10),
    amount_paid: '',
    remarks: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bundle.expenseTransactions.filter((e) => {
      if (statusFilter !== 'All' && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        e.expense_number.toLowerCase().includes(q) ||
        e.vendor_name.toLowerCase().includes(q) ||
        e.purpose.toLowerCase().includes(q) ||
        (e.fund_name || '').toLowerCase().includes(q) ||
        (e.expense_category_name || '').toLowerCase().includes(q)
      );
    });
  }, [bundle.expenseTransactions, search, statusFilter]);

  const selectedFund = useMemo(
    () => bundle.funds.find((f) => f.id === form.fund_id),
    [bundle.funds, form.fund_id]
  );

  const handleCreateExpense = async (submitNow: boolean) => {
    setErrorMsg('');
    setBusy(true);
    try {
      const amt = Number(form.amount_requested);
      if (!amt || amt <= 0) throw new Error('Requested amount must be positive.');
      if (!form.fund_id || !form.expense_category_id) throw new Error('Fund and Expense Category are required.');
      await financeService.createExpenseRequest({
        ...form,
        project_id: form.project_id || null,
        resolution_id: form.resolution_id || null,
        amount_requested: amt,
        submitNow,
        userId,
        billFile,
        extraFiles,
      });
      setShowCreateModal(false);
      setBillFile(null);
      setExtraFiles([]);
      setForm((p) => ({
        ...p,
        vendor_name: '',
        purpose: '',
        description: '',
        amount_requested: '',
        bill_number: '',
      }));
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save expenditure request.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingItem) return;
    setErrorMsg('');
    setBusy(true);
    try {
      await financeService.processExpenseWorkflow({
        expenseId: payingItem.id,
        action: 'paid',
        payment_mode: payForm.payment_mode,
        payment_reference: payForm.payment_reference,
        bank_account_id: payForm.bank_account_id || null,
        payment_date: payForm.payment_date,
        amount_paid: Number(payForm.amount_paid) || payingItem.amount_requested,
        remarks: payForm.remarks,
      });
      setPayingItem(null);
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Payment posting failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Expenditure Management</h2>
          <p className="text-xs text-slate-500">
            Lifecycle: Draft → Submitted → Under Review → Approved → Paid. Funds are deducted strictly upon Paid posting.
          </p>
        </div>

        {isStaff && (
          <button
            type="button"
            onClick={() => {
              setForm((p) => ({
                ...p,
                fund_id: p.fund_id || bundle.funds[0]?.id || '',
                expense_category_id: p.expense_category_id || bundle.expenseCategories[0]?.id || '',
              }));
              setShowCreateModal(true);
            }}
            className="w-full sm:w-auto justify-center px-4 py-2 min-h-[42px] bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New Expense Request</span>
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5 sm:gap-3">
        <div className="relative flex-1 min-w-[200px] w-full sm:w-auto">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search expense #, vendor, purpose, fund..."
            className="w-full pl-9 pr-3 py-2 min-h-[40px] text-xs bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>
        {isStaff && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2 min-h-[40px] text-xs bg-slate-50 border border-slate-200 rounded-lg"
          >
            <option value="All">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="submitted">Submitted</option>
            <option value="under_review">Under Review</option>
            <option value="approved">Approved (Ready to Pay)</option>
            <option value="paid">Paid &amp; Posted</option>
            <option value="returned">Returned</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
          </select>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
          {errorMsg}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Expense # &amp; Date</th>
                <th className="py-3 px-4">Vendor &amp; Purpose</th>
                <th className="py-3 px-4">Fund / Project / Category</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                {isStaff && <th className="py-3 px-4 text-right">Workflow Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="font-mono font-semibold text-slate-900">{exp.expense_number}</div>
                    <div className="text-[11px] text-slate-500">
                      {formatDateIN(exp.expense_date)} · FY {exp.financial_year}
                    </div>
                  </td>
                  <td className="py-3 px-4 max-w-xs">
                    <div className="font-semibold text-slate-900">{exp.vendor_name}</div>
                    <div className="text-slate-700">{exp.purpose}</div>
                    {exp.bill_number && (
                      <div className="text-[11px] text-slate-500 font-mono">Bill: {exp.bill_number}</div>
                    )}
                    {exp.rejection_reason && (
                      <div className="text-[11px] text-rose-600 mt-0.5">Note: {exp.rejection_reason}</div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-800">{exp.fund_name}</div>
                    <div className="text-[11px] text-slate-500">
                      {exp.expense_category_name}
                      {exp.project_name ? ` · ${exp.project_name}` : ''}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-rose-700">
                    {formatINR(exp.amount_paid ?? exp.amount_requested)}
                  </td>
                  <td className="py-3 px-4 uppercase font-semibold text-slate-700">{exp.status.replace('_', ' ')}</td>
                  {isStaff && (
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {(exp.status === 'draft' || exp.status === 'returned') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await financeService.processExpenseWorkflow({
                                  expenseId: exp.id,
                                  action: 'submitted',
                                });
                                await onRefresh();
                              } catch (err: any) {
                                setErrorMsg(err?.message);
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="px-2.5 py-1 bg-orange-600 text-white rounded text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <Send className="w-3 h-3" />
                            <span>Submit</span>
                          </button>
                        )}
                        {exp.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayingItem(exp);
                              setPayForm({
                                payment_mode: (exp.payment_mode as PaymentMode) || 'UPI',
                                payment_reference: '',
                                bank_account_id: bundle.bankAccounts[0]?.id || '',
                                payment_date: new Date().toISOString().slice(0, 10),
                                amount_paid: String(exp.amount_requested),
                                remarks: '',
                              });
                            }}
                            className="px-2.5 py-1 bg-emerald-600 text-white rounded text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <CreditCard className="w-3 h-3" />
                            <span>Record Payment</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await financeService.togglePublishedTransaction('expense', exp.id, !exp.is_published);
                            await onRefresh();
                          }}
                          className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600"
                          title={exp.is_published ? 'Published to Members' : 'Hidden from Members'}
                        >
                          {exp.is_published ? <Eye className="w-3.5 h-3.5 text-emerald-600" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No expenditure records found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Expense Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Create Expenditure Request</h3>
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Fund Source *</label>
                  <select
                    value={form.fund_id}
                    onChange={(e) => setForm({ ...form, fund_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="">Select Fund</option>
                    {bundle.funds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} (Avail: {formatINR(f.available_balance)}
                        {f.is_restricted ? ' · Restricted' : ''})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Expense Category *</label>
                  <select
                    value={form.expense_category_id}
                    onChange={(e) => setForm({ ...form, expense_category_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    {bundle.expenseCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedFund?.is_restricted && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-800">
                  Restricted Fund Purpose: <strong>{selectedFund.purpose}</strong>. Expenses must align with this restriction.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Project / Activity</label>
                  <select
                    value={form.project_id}
                    onChange={(e) => setForm({ ...form, project_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="">General Operations (No Project)</option>
                    {bundle.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Rem: {formatINR(p.remaining_budget)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Linked PHDY Resolution</label>
                  <select
                    value={form.resolution_id}
                    onChange={(e) => setForm({ ...form, resolution_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  >
                    <option value="">None</option>
                    {resolutions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id}: {r.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Vendor / Recipient *</label>
                  <input
                    required
                    value={form.vendor_name}
                    onChange={(e) => setForm({ ...form, vendor_name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Amount Requested (₹) *</label>
                  <input
                    required
                    type="number"
                    min="1"
                    step="0.01"
                    value={form.amount_requested}
                    onChange={(e) => setForm({ ...form, amount_requested: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Expense Date *</label>
                  <input
                    required
                    type="date"
                    value={form.expense_date}
                    onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Purpose *</label>
                  <input
                    required
                    value={form.purpose}
                    onChange={(e) => setForm({ ...form, purpose: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Vendor Bill / Invoice No.</label>
                  <input
                    value={form.bill_number}
                    onChange={(e) => setForm({ ...form, bill_number: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <textarea
                placeholder="Detailed description or breakdown"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                rows={2}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50">
                  <Upload className="w-4 h-4 text-slate-500" />
                  <span>{billFile ? `Bill: ${billFile.name}` : 'Upload Bill / Invoice (PDF/JPG/PNG)'}</span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => setBillFile(e.target.files?.[0] || null)}
                  />
                </label>

                <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50">
                  <Upload className="w-4 h-4 text-slate-500" />
                  <span>
                    {extraFiles.length > 0 ? `${extraFiles.length} supporting photos/docs` : 'Additional Photos / Docs'}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => setExtraFiles(Array.from(e.target.files || []))}
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_published}
                  onChange={(e) => setForm({ ...form, is_published: e.target.checked })}
                />
                <span>Publish to Member Transparency view once paid</span>
              </label>

              <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3.5 py-2 min-h-[40px] border border-slate-300 rounded-lg font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleCreateExpense(false)}
                  className="px-3.5 py-2 min-h-[40px] bg-slate-800 text-white rounded-lg font-semibold"
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleCreateExpense(true)}
                  className="px-4 py-2 min-h-[40px] bg-orange-600 text-white rounded-lg font-semibold"
                >
                  Submit for Approval
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {payingItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Record Payment &amp; Post to Ledger</h3>
            <p className="text-xs text-slate-500">
              Paying <strong>{payingItem.expense_number}</strong> to <strong>{payingItem.vendor_name}</strong>. This
              will create balanced Debit/Credit journal lines and deduct from <strong>{payingItem.fund_name}</strong>.
            </p>
            <form onSubmit={handleRecordPayment} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Amount Paid (₹)</label>
                  <input
                    required
                    type="number"
                    min="1"
                    step="0.01"
                    value={payForm.amount_paid}
                    onChange={(e) => setPayForm({ ...payForm, amount_paid: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Payment Date</label>
                  <input
                    required
                    type="date"
                    value={payForm.payment_date}
                    onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={payForm.payment_mode}
                  onChange={(e) => setPayForm({ ...payForm, payment_mode: e.target.value as PaymentMode })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="UPI">UPI</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cash">Cash</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Other">Other</option>
                </select>
                <input
                  required
                  placeholder="UTR / Cheque / Voucher Ref"
                  value={payForm.payment_reference}
                  onChange={(e) => setPayForm({ ...payForm, payment_reference: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <select
                value={payForm.bank_account_id}
                onChange={(e) => setPayForm({ ...payForm, bank_account_id: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              >
                <option value="">Default Payment Account</option>
                {bundle.bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.account_label} ({b.account_number_masked})
                  </option>
                ))}
              </select>
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingItem(null)}
                  className="px-3.5 py-2 min-h-[42px] border border-slate-300 rounded-lg font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 min-h-[42px] bg-emerald-600 text-white rounded-lg font-semibold"
                >
                  {busy ? 'Posting...' : 'Confirm & Post Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

interface ApprovalProps {
  bundle: FinanceBundle;
  role: FinanceRole;
  userId: string;
  onRefresh: () => Promise<void>;
}

export const ApprovalManagementView: React.FC<ApprovalProps> = ({ bundle, role, userId, onRefresh }) => {
  const isFinanceAdmin = role === 'finance_admin';
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const threshold = Number(bundle.settings?.second_approver_threshold) || 10000;
  const dualEnabled = Boolean(bundle.settings?.enable_dual_approver);

  const pendingIncome = bundle.incomeTransactions.filter((i) =>
    ['submitted', 'under_review'].includes(i.approval_status)
  );
  const pendingExpenses = bundle.expenseTransactions.filter((e) => ['submitted', 'under_review'].includes(e.status));
  const pendingTransfers = bundle.fundTransfers.filter((t) => t.status === 'submitted');

  const fundMap = useMemo(() => {
    const m = new Map<string, number>();
    bundle.funds.forEach((f) => m.set(f.id, f.available_balance));
    return m;
  }, [bundle.funds]);

  const handleIncomeDecision = async (id: string, action: 'approved' | 'rejected' | 'returned') => {
    setErrorMsg('');
    let remarks: string | undefined;
    if (action !== 'approved') {
      const r = window.prompt(`Enter mandatory remarks to ${action} this income entry:`);
      if (!r || !r.trim()) return;
      remarks = r.trim();
    }
    setBusyId(id);
    try {
      await financeService.processIncomeApproval(id, action, remarks);
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Approval failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleExpenseDecision = async (
    id: string,
    action: 'under_review' | 'approved' | 'rejected' | 'returned'
  ) => {
    setErrorMsg('');
    let remarks: string | undefined;
    if (action === 'rejected' || action === 'returned') {
      const r = window.prompt(`Enter mandatory remarks to ${action} this expenditure:`);
      if (!r || !r.trim()) return;
      remarks = r.trim();
    }
    setBusyId(id);
    try {
      await financeService.processExpenseWorkflow({ expenseId: id, action, remarks });
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Workflow action failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Approval Management Queue</h2>
        <p className="text-xs text-slate-500">
          Self-approval is blocked at database level.
          {dualEnabled
            ? ` Transactions >= ${formatINR(threshold)} require dual Finance Admin approval.`
            : ' Single Finance Admin approval active.'}
        </p>
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
          {errorMsg}
        </div>
      )}

      {/* Pending Expenditures */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Pending Expenditure Requests ({pendingExpenses.length})
        </h3>
        <div className="divide-y divide-slate-100 text-xs">
          {pendingExpenses.map((exp) => {
            const avail = fundMap.get(exp.fund_id) ?? 0;
            const sufficient = avail >= exp.amount_requested;
            const isSelf = exp.requested_by === userId;
            return (
              <div key={exp.id} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-slate-900">{exp.expense_number}</span>
                    <span className="text-slate-400">·</span>
                    <span className="font-semibold text-slate-800">{exp.vendor_name}</span>
                    <span className="text-slate-400">·</span>
                    <span className="uppercase font-semibold text-amber-700">{exp.status.replace('_', ' ')}</span>
                    {dualEnabled && exp.amount_requested >= threshold && (
                      <span className="text-[11px] font-semibold text-blue-700">· Dual Approval Required</span>
                    )}
                  </div>
                  <p className="text-slate-600">
                    {exp.purpose} · Fund: <strong>{exp.fund_name}</strong> (Avail: {formatINR(avail)})
                    {!sufficient && <span className="text-rose-600 font-semibold ml-2">Insufficient Fund Balance</span>}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className="font-mono tabular-nums font-bold text-base text-rose-700 mr-1">
                    {formatINR(exp.amount_requested)}
                  </span>
                  {isFinanceAdmin && !isSelf && (
                    <>
                      {exp.status === 'submitted' && (
                        <button
                          type="button"
                          disabled={busyId === exp.id}
                          onClick={() => handleExpenseDecision(exp.id, 'under_review')}
                          className="px-3 py-1.5 min-h-[38px] border border-slate-300 rounded-lg font-semibold hover:bg-slate-50"
                        >
                          Review
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === exp.id || !sufficient}
                        onClick={() => handleExpenseDecision(exp.id, 'approved')}
                        className="px-3 py-1.5 min-h-[38px] bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-lg font-semibold inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === exp.id}
                        onClick={() => handleExpenseDecision(exp.id, 'returned')}
                        className="px-2.5 py-1.5 min-h-[38px] bg-amber-100 text-amber-800 rounded-lg font-semibold inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Return</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === exp.id}
                        onClick={() => handleExpenseDecision(exp.id, 'rejected')}
                        className="px-2.5 py-1.5 min-h-[38px] bg-rose-600 text-white rounded-lg font-semibold inline-flex items-center gap-1"
                      >
                        <XCircle className="w-3 h-3" />
                        <span>Reject</span>
                      </button>
                    </>
                  )}
                  {isSelf && <span className="text-[11px] text-slate-400 italic">Self-approval locked</span>}
                </div>
              </div>
            );
          })}
          {pendingExpenses.length === 0 && (
            <p className="py-6 text-center text-slate-400">No expenditure requests awaiting approval.</p>
          )}
        </div>
      </div>

      {/* Pending Income Approvals */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Pending Income &amp; Contribution Approvals ({pendingIncome.length})
        </h3>
        <div className="divide-y divide-slate-100 text-xs">
          {pendingIncome.map((inc) => {
            const isSelf = inc.created_by === userId;
            return (
              <div key={inc.id} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-semibold text-slate-900">
                    {inc.receipt_number} · {inc.payer_display_name} · {inc.fund_name}
                  </div>
                  <div className="text-slate-600">
                    {inc.purpose} · {inc.payment_mode}
                    {inc.payment_reference ? ` · Ref: ${inc.payment_reference}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className="font-mono tabular-nums font-bold text-base text-emerald-700 mr-1">
                    {formatINR(inc.amount)}
                  </span>
                  {isFinanceAdmin && !isSelf && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === inc.id}
                        onClick={() => handleIncomeDecision(inc.id, 'approved')}
                        className="px-3 py-1.5 min-h-[38px] bg-emerald-600 text-white rounded-lg font-semibold"
                      >
                        Approve &amp; Post
                      </button>
                      <button
                        type="button"
                        disabled={busyId === inc.id}
                        onClick={() => handleIncomeDecision(inc.id, 'rejected')}
                        className="px-3 py-1.5 min-h-[38px] bg-rose-600 text-white rounded-lg font-semibold"
                      >
                        Reject
                      </button>
                    </>
                  )}
                  {isSelf && <span className="text-[11px] text-slate-400 italic">Self-approval locked</span>}
                </div>
              </div>
            );
          })}
          {pendingIncome.length === 0 && (
            <p className="py-6 text-center text-slate-400">No income entries awaiting approval.</p>
          )}
        </div>
      </div>

      {/* Pending Transfers */}
      {pendingTransfers.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Pending Inter-Fund Transfers ({pendingTransfers.length})</h3>
          <div className="divide-y divide-slate-100 text-xs">
            {pendingTransfers.map((tr) => (
              <div key={tr.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900">
                    {tr.transfer_number}: {tr.from_fund_name} → {tr.to_fund_name}
                  </div>
                  <div className="text-slate-500">{tr.reason}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className="font-mono font-bold text-slate-900 mr-1">{formatINR(tr.amount)}</span>
                  {isFinanceAdmin && tr.requested_by !== userId && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await financeService.processFundTransfer(tr.id, 'approved');
                          await onRefresh();
                        }}
                        className="px-3 py-1.5 min-h-[38px] bg-emerald-600 text-white rounded-lg font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const r = window.prompt('Rejection reason:');
                          if (!r) return;
                          await financeService.processFundTransfer(tr.id, 'rejected', r);
                          await onRefresh();
                        }}
                        className="px-3 py-1.5 min-h-[38px] bg-rose-600 text-white rounded-lg font-semibold"
                      >
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
