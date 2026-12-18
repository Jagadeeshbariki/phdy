import React, { useMemo, useState } from 'react';
import {
  FinanceBundle,
  financeService,
  getIndianFinancialYear,
  getLocalDateISO,
} from '../../services/financeService';
import { FinanceRole } from '../../types/finance';
import { formatDateIN, formatINR } from '../../utils/financeExports';
import { getCurrentFinancialYear } from '../../../types';
import { ArrowLeftRight, Lock, Plus, Unlock, CheckCircle2, XCircle } from 'lucide-react';

interface Props {
  bundle: FinanceBundle;
  role: FinanceRole;
  userId: string;
  onRefresh: () => Promise<void>;
}

export const FundsAndTransfersView: React.FC<Props> = ({ bundle, role, userId, onRefresh }) => {
  const isFinanceAdmin = role === 'finance_admin';
  const isStaff = isFinanceAdmin || role === 'financial_officer';
  const fyStartMonth = Number(bundle.settings?.financial_year_start_month) || 4;

  const [showCreateFund, setShowCreateFund] = useState(false);
  const [showAllocModal, setShowAllocModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [rejectModal, setRejectModal] = useState<{ id: string } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [fundForm, setFundForm] = useState({
    name: '',
    fund_type: 'Other Income',
    description: '',
    source_id: '',
    allocated_amount: '0',
    is_restricted: false,
    purpose: '',
  });

  const [allocForm, setAllocForm] = useState({
    fund_id: '',
    project_id: '',
    financial_year: bundle.settings?.active_financial_year || getCurrentFinancialYear(fyStartMonth),
    allocated_amount: '',
    purpose: '',
  });

  const [transferForm, setTransferForm] = useState({
    from_fund_id: '',
    to_fund_id: '',
    amount: '',
    transfer_date: getLocalDateISO(),
    reason: '',
  });

  const derivedTransferFY = useMemo(
    () => getIndianFinancialYear(transferForm.transfer_date, fyStartMonth),
    [transferForm.transfer_date, fyStartMonth]
  );

  const handleCreateFund = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      await financeService.createFund({
        name: fundForm.name,
        fund_type: fundForm.fund_type,
        description: fundForm.description,
        source_id: fundForm.source_id || null,
        allocated_amount: Number(fundForm.allocated_amount) || 0,
        is_restricted: fundForm.is_restricted,
        purpose: fundForm.purpose,
        userId,
      });
      setShowCreateFund(false);
      setFundForm({
        name: '',
        fund_type: 'Other Income',
        description: '',
        source_id: '',
        allocated_amount: '0',
        is_restricted: false,
        purpose: '',
      });
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to create fund.');
    } finally {
      setBusy(false);
    }
  };

  const handleAllocateFund = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      await financeService.createFundAllocation({
        fund_id: allocForm.fund_id,
        project_id: allocForm.project_id || null,
        financial_year: allocForm.financial_year,
        allocated_amount: Number(allocForm.allocated_amount),
        purpose: allocForm.purpose,
        userId,
      });
      setShowAllocModal(false);
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to record allocation.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      const fromFund = bundle.funds.find((f) => f.id === transferForm.from_fund_id);
      if (fromFund?.is_restricted) {
        throw new Error(`"${fromFund.name}" is a restricted fund and cannot be transferred out.`);
      }
      await financeService.createFundTransfer({
        from_fund_id: transferForm.from_fund_id,
        to_fund_id: transferForm.to_fund_id,
        amount: Number(transferForm.amount),
        transfer_date: transferForm.transfer_date,
        reason: transferForm.reason,
        userId,
        fyStartMonth,
      });
      setShowTransferModal(false);
      setTransferForm({
        from_fund_id: '',
        to_fund_id: '',
        amount: '',
        transfer_date: getLocalDateISO(),
        reason: '',
      });
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to submit transfer.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransferDecision = async (id: string, action: 'approved' | 'rejected') => {
    setErrorMsg('');
    if (action === 'rejected') {
      setRejectReason('');
      setRejectModal({ id });
      return;
    }
    setBusy(true);
    try {
      await financeService.processFundTransfer(id, 'approved');
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRejectTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModal) return;
    const trimmed = rejectReason.trim();
    if (!trimmed) {
      setErrorMsg('Rejection reason is mandatory.');
      return;
    }
    setErrorMsg('');
    setBusy(true);
    try {
      await financeService.processFundTransfer(rejectModal.id, 'rejected', trimmed);
      setRejectModal(null);
      setRejectReason('');
      await onRefresh();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Rejection failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Fund Management &amp; Utilization</h2>
          <p className="text-xs text-slate-500">
            Balances are calculated dynamically from posted income, paid expenditures, and approved transfers.
          </p>
        </div>

        {isStaff && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {isFinanceAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setShowCreateFund(true);
                  }}
                  className="px-3.5 py-2 min-h-[40px] bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>New Custom Fund</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setAllocForm((prev) => ({ ...prev, fund_id: bundle.funds[0]?.id || '' }));
                    setShowAllocModal(true);
                  }}
                  className="px-3.5 py-2 min-h-[40px] bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
                >
                  Allocate to Project
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setTransferForm((prev) => ({
                  ...prev,
                  from_fund_id: bundle.funds.find((f) => !f.is_restricted)?.id || '',
                  to_fund_id: bundle.funds[1]?.id || '',
                }));
                setShowTransferModal(true);
              }}
              className="px-3.5 py-2 min-h-[40px] bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Inter-Fund Transfer</span>
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
          {errorMsg}
        </div>
      )}

      {/* Fund Directory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Fund ID &amp; Name</th>
                <th className="py-3 px-4">Type &amp; Restriction</th>
                <th className="py-3 px-4">Purpose</th>
                <th className="py-3 px-4 text-right">Allocated</th>
                <th className="py-3 px-4 text-right">Received</th>
                <th className="py-3 px-4 text-right">Utilized</th>
                <th className="py-3 px-4 text-right">Available</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {bundle.funds.map((fund) => (
                <tr key={fund.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{fund.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {fund.fund_code} · {fund.funding_source_name || 'Internal'} · {formatDateIN(fund.created_at)}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="text-slate-700 font-medium">{fund.fund_type}</div>
                    <div className="flex items-center gap-1 text-[11px] mt-0.5 text-slate-500">
                      {fund.is_restricted ? (
                        <>
                          <Lock className="w-3 h-3 text-amber-600" />
                          <span className="text-amber-700 font-semibold">Restricted</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3 h-3 text-emerald-600" />
                          <span>Unrestricted</span>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4 max-w-xs text-slate-600">{fund.purpose}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatINR(fund.allocated_amount)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                    {formatINR(fund.received_amount)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-700">
                    {formatINR(fund.utilized_amount)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                    {formatINR(fund.available_balance)}
                  </td>
                  <td className="py-3 px-4 capitalize text-slate-700 font-medium">{fund.status}</td>
                </tr>
              ))}
              {bundle.funds.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    No funds configured yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Allocations & Transfers Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Recent Fund Allocations</h3>
          <div className="divide-y divide-slate-100 text-xs">
            {bundle.fundAllocations.map((a) => (
              <div key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-800">{a.fund_name || 'Fund'}</p>
                  <p className="text-[11px] text-slate-500">
                    {a.project_name ? `Project: ${a.project_name} · ` : ''}
                    {a.purpose} · FY {a.financial_year}
                  </p>
                </div>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {formatINR(a.allocated_amount)}
                </span>
              </div>
            ))}
            {bundle.fundAllocations.length === 0 && (
              <p className="py-6 text-center text-xs text-slate-400">No explicit project allocations recorded yet.</p>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Inter-Fund Transfers</h3>
          <div className="divide-y divide-slate-100 text-xs">
            {bundle.fundTransfers.map((tr) => (
              <div key={tr.id} className="py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {tr.from_fund_name} → {tr.to_fund_name}
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">{formatINR(tr.amount)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {tr.transfer_number} · {formatDateIN(tr.transfer_date)} · {tr.reason}
                  </span>
                  <span className="uppercase font-semibold text-slate-700">{tr.status}</span>
                </div>
                {isFinanceAdmin && tr.status === 'submitted' && tr.requested_by !== userId && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTransferDecision(tr.id, 'approved')}
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold rounded flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Approve &amp; Post</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTransferDecision(tr.id, 'rejected')}
                      className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold rounded flex items-center gap-1"
                    >
                      <XCircle className="w-3 h-3" />
                      <span>Reject</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
            {bundle.fundTransfers.length === 0 && (
              <p className="py-6 text-center text-xs text-slate-400">No inter-fund transfers recorded yet.</p>
            )}
          </div>
        </div>
      </div>

      {/* Create Fund Modal */}
      {showCreateFund && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Create Custom Fund Category</h3>
            {errorMsg && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
                {errorMsg}
              </div>
            )}
            <form onSubmit={handleCreateFund} className="space-y-3 text-xs">
              <input
                required
                placeholder="Fund Name"
                value={fundForm.name}
                onChange={(e) => setFundForm({ ...fundForm, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Fund Type (e.g. CSR / Campaign)"
                  value={fundForm.fund_type}
                  onChange={(e) => setFundForm({ ...fundForm, fund_type: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
                <select
                  value={fundForm.source_id}
                  onChange={(e) => setFundForm({ ...fundForm, source_id: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="">Select Funding Source</option>
                  {bundle.fundSources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <input
                required
                placeholder="Specified Fund Purpose"
                value={fundForm.purpose}
                onChange={(e) => setFundForm({ ...fundForm, purpose: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <textarea
                placeholder="Description"
                value={fundForm.description}
                onChange={(e) => setFundForm({ ...fundForm, description: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                rows={2}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Initial Allocation Target (₹)"
                  value={fundForm.allocated_amount}
                  onChange={(e) => setFundForm({ ...fundForm, allocated_amount: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
                <label className="flex items-center gap-2 font-medium text-slate-700 min-h-[38px]">
                  <input
                    type="checkbox"
                    checked={fundForm.is_restricted}
                    onChange={(e) => setFundForm({ ...fundForm, is_restricted: e.target.checked })}
                  />
                  <span>Restricted Fund</span>
                </label>
              </div>
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setShowCreateFund(false);
                  }}
                  className="px-3.5 py-2 min-h-[42px] border border-slate-300 rounded-lg font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 min-h-[42px] bg-orange-600 text-white rounded-lg font-semibold"
                >
                  {busy ? 'Saving...' : 'Create Fund'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Allocate Modal */}
      {showAllocModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Allocate Fund to Project</h3>
            {errorMsg && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
                {errorMsg}
              </div>
            )}
            <form onSubmit={handleAllocateFund} className="space-y-3 text-xs">
              <select
                required
                value={allocForm.fund_id}
                onChange={(e) => setAllocForm({ ...allocForm, fund_id: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              >
                <option value="">Select Fund</option>
                {bundle.funds.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} (Avail: {formatINR(f.available_balance)})
                  </option>
                ))}
              </select>
              <select
                value={allocForm.project_id}
                onChange={(e) => setAllocForm({ ...allocForm, project_id: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              >
                <option value="">Select Project (Optional)</option>
                {bundle.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                required
                type="number"
                min="1"
                step="0.01"
                placeholder="Amount (₹)"
                value={allocForm.allocated_amount}
                onChange={(e) => setAllocForm({ ...allocForm, allocated_amount: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <input
                required
                placeholder="Allocation Purpose"
                value={allocForm.purpose}
                onChange={(e) => setAllocForm({ ...allocForm, purpose: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setShowAllocModal(false);
                  }}
                  className="px-3.5 py-2 min-h-[42px] border border-slate-300 rounded-lg font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 min-h-[42px] bg-slate-900 text-white rounded-lg font-semibold"
                >
                  {busy ? 'Saving...' : 'Save Allocation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inter-Fund Transfer Modal */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Request Inter-Fund Transfer</h3>
            <p className="text-xs text-slate-500">
              Restricted funds cannot be transferred out. Transfers require Finance Admin approval before posting.
            </p>
            {errorMsg && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
                {errorMsg}
              </div>
            )}
            <form onSubmit={handleCreateTransfer} className="space-y-3 text-xs">
              <select
                required
                value={transferForm.from_fund_id}
                onChange={(e) => setTransferForm({ ...transferForm, from_fund_id: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              >
                <option value="">Source Fund (Unrestricted Only)</option>
                {bundle.funds
                  .filter((f) => !f.is_restricted)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} (Avail: {formatINR(f.available_balance)})
                    </option>
                  ))}
              </select>
              <select
                required
                value={transferForm.to_fund_id}
                onChange={(e) => setTransferForm({ ...transferForm, to_fund_id: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              >
                <option value="">Destination Fund</option>
                {bundle.funds
                  .filter((f) => f.id !== transferForm.from_fund_id)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder="Transfer Amount (₹)"
                  value={transferForm.amount}
                  onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
                <div>
                  <input
                    required
                    type="date"
                    value={transferForm.transfer_date}
                    onChange={(e) => setTransferForm({ ...transferForm, transfer_date: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                  <div className="mt-1 text-[11px] font-semibold text-orange-700">
                    Financial Year: FY {derivedTransferFY}
                  </div>
                </div>
              </div>
              <input
                required
                placeholder="Reason for Transfer"
                value={transferForm.reason}
                onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setShowTransferModal(false);
                  }}
                  className="px-3.5 py-2 min-h-[42px] border border-slate-300 rounded-lg font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 min-h-[42px] bg-orange-600 text-white rounded-lg font-semibold"
                >
                  {busy ? 'Submitting...' : 'Submit Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Transfer Remarks Modal */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Reject Inter-Fund Transfer</h3>
            <p className="text-xs text-slate-500">Provide a clear reason for rejecting this inter-fund transfer request.</p>
            {errorMsg && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
                {errorMsg}
              </div>
            )}
            <form onSubmit={handleConfirmRejectTransfer} className="space-y-3 text-xs">
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Enter mandatory rejection reason..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setRejectModal(null);
                  }}
                  className="px-3.5 py-2 min-h-[40px] border border-slate-300 rounded-lg font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 min-h-[40px] bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-semibold"
                >
                  {busy ? 'Rejecting...' : 'Confirm Rejection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
