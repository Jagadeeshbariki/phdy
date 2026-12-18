import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collectAvailableFinancialYears,
  FinanceBundle,
  financeService,
  getFinancialYearRangeLabel,
  getMonthNameFromDate,
  getMonthSequenceForFY,
} from '../../services/financeService';
import { getCurrentFinancialYear } from '../../../types';
import { BankReconciliationRow, FinanceRole } from '../../types/finance';
import {
  downloadFinancialReportExcel,
  downloadFinancialReportPDF,
  formatDateIN,
  formatINR,
  formatINRPlain,
  parseBankStatementCSV,
} from '../../utils/financeExports';
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  FileText,
  Shield,
  Settings as SettingsIcon,
  Plus,
  Copy,
  Check,
  Database,
} from 'lucide-react';
import { adminUsersService } from '../../../lib/supabaseClient';

interface ReconViewProps {
  bundle: FinanceBundle;
  userId: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export const BankReconciliationView: React.FC<ReconViewProps> = ({
  bundle,
  userId,
  onRefresh,
  onToast,
}) => {
  const [selectedBankId, setSelectedBankId] = useState<string>(bundle.bankAccounts[0]?.id || '');
  const [statusFilter, setStatusFilter] = useState<'all' | 'matched' | 'unmatched' | 'manually_reviewed'>('all');
  const [importing, setImporting] = useState(false);

  const activeBank = useMemo(
    () => bundle.bankAccounts.find((b) => b.id === selectedBankId) || bundle.bankAccounts[0],
    [bundle.bankAccounts, selectedBankId]
  );

  const filteredRows = useMemo(() => {
    return bundle.bankReconciliations.filter((r) => {
      if (activeBank && r.bank_account_id !== activeBank.id) return false;
      if (statusFilter !== 'all' && r.reconciliation_status !== statusFilter) return false;
      return true;
    });
  }, [bundle.bankReconciliations, activeBank, statusFilter]);

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeBank) return;
    setImporting(true);
    try {
      const text = await file.text();
      const parsed = parseBankStatementCSV(text);
      if (parsed.length === 0) {
        onToast('No valid statement rows detected in CSV. Include Date, Description, Credit/Debit, Reference columns.', true);
        return;
      }
      const count = await financeService.importBankStatementRows({
        bank_account_id: activeBank.id,
        rows: parsed,
        incomeTransactions: bundle.incomeTransactions,
        expenseTransactions: bundle.expenseTransactions,
        userId,
      });
      await onRefresh();
      onToast(`Imported ${count} bank statement rows and ran automatic reference matching.`);
    } catch (err: any) {
      onToast(err?.message || 'CSV import failed.', true);
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const handleMarkReviewed = async (row: BankReconciliationRow) => {
    try {
      await financeService.updateBankReconciliation({
        id: row.id,
        reconciliation_status: 'manually_reviewed',
        review_notes: 'Reviewed by finance officer — pending supporting voucher or bank memo',
        userId,
      });
      await onRefresh();
      onToast('Statement line marked as manually reviewed.');
    } catch (err: any) {
      onToast(err?.message || 'Update failed.', true);
    }
  };

  const matchedCount = filteredRows.filter((r) => r.reconciliation_status === 'matched').length;
  const unmatchedCount = filteredRows.filter((r) => r.reconciliation_status === 'unmatched').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Bank Statement Reconciliation</h2>
          <p className="text-sm text-slate-600">
            Import CSV bank statements and verify entries against posted income and paid expenses. Imported rows never
            auto-post unverified ledger entries.
          </p>
        </div>

        <label className="w-full sm:w-auto justify-center inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 min-h-[42px] text-xs font-semibold text-white hover:bg-orange-700">
          <Upload className="h-4 w-4" />
          {importing ? 'Importing...' : 'Import Statement CSV'}
          <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" disabled={importing} />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <label className="block text-xs font-medium text-slate-500">Bank Account</label>
          <select
            value={activeBank?.id || ''}
            onChange={(e) => setSelectedBankId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm font-semibold text-slate-900"
          >
            {bundle.bankAccounts.map((b) => (
              <option key={b.id} value={b.id}>
                {b.account_label} ({b.account_number_masked})
              </option>
            ))}
          </select>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Matched Statement Entries</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">{matchedCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Unmatched Entries Requiring Review</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">{unmatchedCount}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'matched', 'unmatched', 'manually_reviewed'] as const).map((st) => (
          <button
            key={st}
            onClick={() => setStatusFilter(st)}
            className={`rounded-lg px-3 py-2 min-h-[38px] text-xs font-semibold capitalize ${
              statusFilter === st ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {st.replace('_', ' ')}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Bank Reference</th>
                <th className="px-4 py-3 font-semibold">Narration</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold text-right">Amount</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No bank statement entries uploaded yet for this filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">{formatDateIN(r.statement_date)}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{r.bank_reference || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-800">{r.narration}</td>
                    <td className="px-4 py-2.5 uppercase font-semibold">{r.statement_type}</td>
                    <td className="px-4 py-2.5 text-right font-bold tabular-nums">{formatINR(r.amount)}</td>
                    <td className="px-4 py-2.5">
                      {r.reconciliation_status === 'matched' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" /> Matched
                        </span>
                      ) : r.reconciliation_status === 'manually_reviewed' ? (
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                          Reviewed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                          <AlertTriangle className="h-3 w-3" /> Unmatched
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {r.reconciliation_status === 'unmatched' && (
                        <button
                          onClick={() => handleMarkReviewed(r)}
                          className="text-xs font-semibold text-orange-600 hover:underline"
                        >
                          Mark Reviewed
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

interface FinancialReportsViewProps {
  bundle: FinanceBundle;
  role: FinanceRole;
}

export const FinancialReportsView: React.FC<FinancialReportsViewProps> = ({ bundle, role }) => {
  const isAdmin = role === 'finance_admin';
  const isStaff = role === 'finance_admin' || role === 'financial_officer';
  const fyStartMonth = Number(bundle.settings?.financial_year_start_month) || 4;
  const defaultActiveFY = bundle.settings?.active_financial_year || getCurrentFinancialYear(fyStartMonth);
  const [selectedFY, setSelectedFY] = useState<string>(defaultActiveFY);
  const hasManualFYRef = useRef(false);

  useEffect(() => {
    if (!hasManualFYRef.current) {
      setSelectedFY(defaultActiveFY);
    }
  }, [defaultActiveFY]);

  const availableFYs = useMemo(
    () => collectAvailableFinancialYears(bundle, selectedFY === 'All' ? [] : [selectedFY]),
    [bundle, selectedFY]
  );

  const exportReport = (reportId: string, format: 'pdf' | 'xlsx') => {
    const fyInc = bundle.incomeTransactions.filter(
      (i) => i.approval_status === 'posted' && (selectedFY === 'All' || i.financial_year === selectedFY)
    );
    const fyExp = bundle.expenseTransactions.filter(
      (e) => e.status === 'paid' && (selectedFY === 'All' || e.financial_year === selectedFY)
    );

    let title = '';
    let columns: string[] = [];
    let rows: Array<Array<string | number>> = [];
    let summaryLine = '';

    switch (reportId) {
      case 'monthly': {
        title = `Monthly Income & Expenditure (${selectedFY})`;
        columns = ['Month', 'Income', 'Expenditure', 'Net Surplus / Deficit'];
        const months = getMonthSequenceForFY(fyStartMonth);
        rows = months.map((m) => {
          const inc = fyInc
            .filter((i) => (i.contribution_month || getMonthNameFromDate(i.transaction_date)).toLowerCase() === m.toLowerCase())
            .reduce((s, i) => s + i.amount, 0);
          const exp = fyExp
            .filter((e) => getMonthNameFromDate(e.payment_date || e.expense_date).toLowerCase() === m.toLowerCase())
            .reduce((s, e) => s + (e.amount_paid ?? e.amount_requested), 0);
          return [m, formatINRPlain(inc), formatINRPlain(exp), formatINRPlain(inc - exp)];
        });
        break;
      }
      case 'annual': {
        title = `Annual Income & Expenditure Statement (${selectedFY})`;
        columns = ['Type', 'Ref #', 'Date', 'Category', 'Party / Purpose', 'Amount'];
        rows = [
          ...fyInc.map((i) => ['INCOME', i.receipt_number, formatDateIN(i.transaction_date), i.fund_name || '', i.purpose, formatINRPlain(i.amount)]),
          ...fyExp.map((e) => ['EXPENSE', e.expense_number, formatDateIN(e.payment_date || e.expense_date), e.expense_category_name || '', e.purpose, formatINRPlain(e.amount_paid ?? e.amount_requested)]),
        ];
        const tInc = fyInc.reduce((s, i) => s + i.amount, 0);
        const tExp = fyExp.reduce((s, e) => s + (e.amount_paid ?? e.amount_requested), 0);
        summaryLine = `Total Income: ${formatINRPlain(tInc)} | Total Expenditure: ${formatINRPlain(tExp)} | Net: ${formatINRPlain(tInc - tExp)}`;
        break;
      }
      case 'fund_util': {
        title = 'Fund-wise Utilization & Available Balance';
        columns = ['Fund Code', 'Fund Name', 'Restricted', 'Received', 'Utilized', 'Available Balance'];
        rows = bundle.funds.map((f) => [
          f.fund_code,
          f.name,
          f.is_restricted ? 'Yes' : 'No',
          formatINRPlain(f.received_amount),
          formatINRPlain(f.utilized_amount),
          formatINRPlain(f.available_balance),
        ]);
        break;
      }
      case 'projects': {
        title = 'Project-wise Financial Utilization Report';
        columns = ['Code', 'Project Name', 'Status', 'Approved Budget', 'Paid Spent', 'Remaining'];
        rows = bundle.projects.map((p) => [
          p.project_code,
          p.name,
          p.status,
          formatINRPlain(p.approved_budget),
          formatINRPlain(p.total_expenditure),
          formatINRPlain(p.remaining_budget),
        ]);
        break;
      }
      case 'expense_cat': {
        title = `Expense Category Summary (${selectedFY})`;
        columns = ['Category', 'Transaction Count', 'Total Paid'];
        rows = bundle.expenseCategories.map((c) => {
          const list = fyExp.filter((e) => e.expense_category_id === c.id);
          const total = list.reduce((s, e) => s + (e.amount_paid ?? e.amount_requested), 0);
          return [c.name, list.length, formatINRPlain(total)];
        });
        break;
      }
      case 'donors': {
        title = `Donor-wise Contribution Report (${selectedFY})`;
        columns = ['Donor / Member', 'Receipt #', 'Date', 'Fund', 'Mode', 'Amount'];
        rows = fyInc
          .filter((i) => !i.is_member_contribution)
          .map((i) => [
            i.payer_display_name,
            i.receipt_number,
            formatDateIN(i.transaction_date),
            i.fund_name || '',
            i.payment_mode,
            formatINRPlain(i.amount),
          ]);
        break;
      }
      case 'contributions': {
        title = `Membership Contribution Summary (${selectedFY})`;
        columns = ['Member Name', 'Receipt #', 'Month', 'Date', 'Mode', 'Amount'];
        rows = fyInc
          .filter((i) => i.is_member_contribution)
          .map((i) => [
            i.payer_display_name,
            i.receipt_number,
            i.contribution_month || '—',
            formatDateIN(i.transaction_date),
            i.payment_mode,
            formatINRPlain(i.amount),
          ]);
        break;
      }
      case 'budget_actual': {
        title = `Budget vs Actual Report (${selectedFY})`;
        columns = ['Budget Code', 'Title', 'Planned Budget', 'Actual Paid', 'Variance'];
        rows = bundle.budgets
          .filter((b) => selectedFY === 'All' || b.financial_year === selectedFY)
          .map((b) => {
            const actual = fyExp
              .filter((e) => (!b.fund_id || e.fund_id === b.fund_id) && (!b.project_id || e.project_id === b.project_id))
              .reduce((s, e) => s + (e.amount_paid ?? e.amount_requested), 0);
            return [b.budget_code, b.title, formatINRPlain(b.total_amount), formatINRPlain(actual), formatINRPlain(b.total_amount - actual)];
          });
        break;
      }
      case 'pending_approvals': {
        title = 'Pending Approval Queue Report';
        columns = ['Type', 'Reference', 'Party', 'Purpose', 'Status', 'Amount'];
        rows = [
          ...bundle.incomeTransactions
            .filter((i) => ['submitted', 'under_review'].includes(i.approval_status))
            .map((i) => ['Income', i.receipt_number, i.payer_display_name, i.purpose, i.approval_status, formatINRPlain(i.amount)]),
          ...bundle.expenseTransactions
            .filter((e) => ['submitted', 'under_review', 'approved'].includes(e.status))
            .map((e) => ['Expense', e.expense_number, e.vendor_name, e.purpose, e.status, formatINRPlain(e.amount_requested)]),
        ];
        break;
      }
      case 'ledger': {
        title = `Double-Entry Financial Ledger (${selectedFY})`;
        columns = ['Entry #', 'Date', 'Source', 'Description', 'Status', 'Amount'];
        rows = bundle.journalEntries
          .filter((je) => selectedFY === 'All' || je.financial_year === selectedFY)
          .map((je) => {
            const amt = (je.lines || []).reduce((s, l) => s + l.debit_amount, 0);
            return [je.entry_number, formatDateIN(je.entry_date), je.source_type, je.description, je.status, formatINRPlain(amt)];
          });
        break;
      }
      case 'bank_recon': {
        title = 'Bank Reconciliation Statement';
        columns = ['Date', 'Reference', 'Narration', 'Type', 'Amount', 'Status'];
        rows = bundle.bankReconciliations.map((r) => [
          formatDateIN(r.statement_date),
          r.bank_reference || '—',
          r.narration || '',
          r.statement_type.toUpperCase(),
          formatINRPlain(r.amount),
          r.reconciliation_status,
        ]);
        break;
      }
      default: {
        title = 'PHDY Finance Audit Trail Log';
        columns = ['Timestamp', 'Actor', 'Role', 'Action', 'Entity', 'Reason'];
        rows = bundle.auditLogs.map((a) => [
          formatDateIN(a.created_at),
          a.actor_email || '',
          a.actor_role || '',
          a.action,
          a.entity_type,
          a.reason || '',
        ]);
        break;
      }
    }

    if (format === 'pdf') {
      downloadFinancialReportPDF({
        title,
        subtitle: `Financial Year: ${selectedFY} • Generated from live verified PHDY database`,
        columns,
        rows,
        summaryLine,
        filename: `PHDY_${reportId}_${selectedFY}.pdf`,
      });
    } else {
      downloadFinancialReportExcel({
        sheetName: title,
        columns,
        rows,
        filename: `PHDY_${reportId}_${selectedFY}.xlsx`,
      });
    }
  };

  const reportCards = [
    { id: 'monthly', title: 'Monthly Income & Expenditure', desc: 'Month-by-month cash flow summary', minRole: 'member' },
    { id: 'annual', title: 'Annual Financial Statement', desc: 'Full fiscal year receipts & payments', minRole: 'member' },
    { id: 'fund_util', title: 'Fund-wise Utilization', desc: 'Balance, inflows & utilization per fund', minRole: 'member' },
    { id: 'projects', title: 'Project-wise Expenditure', desc: 'Village project budgets vs actual spending', minRole: 'member' },
    { id: 'expense_cat', title: 'Expense Category Report', desc: 'Spending grouped by activity category', minRole: 'member' },
    { id: 'contributions', title: 'Membership Contribution Report', desc: 'Member contribution ledger summary', minRole: 'member' },
    { id: 'budget_actual', title: 'Budget vs Actual Variance', desc: 'Planned allocations compared to payouts', minRole: 'member' },
    { id: 'donors', title: 'Donor-wise Contribution Report', desc: 'Confidential donor details (Staff/Admin)', minRole: 'staff' },
    { id: 'pending_approvals', title: 'Pending Approvals Report', desc: 'Transactions awaiting review or payment', minRole: 'staff' },
    { id: 'ledger', title: 'Financial General Ledger', desc: 'Double-entry posted journal extract', minRole: 'staff' },
    { id: 'bank_recon', title: 'Bank Reconciliation Report', desc: 'Matched & unmatched statement audit', minRole: 'staff' },
    { id: 'audit', title: 'Audit Trail History', desc: 'Immutable user & approval log (Admin)', minRole: 'admin' },
  ].filter((r) => {
    if (r.minRole === 'admin') return isAdmin;
    if (r.minRole === 'staff') return isStaff;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Financial Statements & Reports</h2>
          <p className="text-sm text-slate-600">
            Generate official PDF statements and Excel (.xlsx) spreadsheets directly from verified live records.
          </p>
        </div>

        <select
          value={selectedFY}
          onChange={(e) => {
            hasManualFYRef.current = true;
            setSelectedFY(e.target.value);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
        >
          {availableFYs.map((fy) => (
            <option key={fy} value={fy}>
              FY {fy}
            </option>
          ))}
          <option value="All">All Financial Years</option>
        </select>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {reportCards.map((r) => (
          <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{r.title}</h3>
              <p className="mt-1 text-xs text-slate-600">{r.desc}</p>
            </div>
            <div className="mt-4 flex items-center gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => exportReport(r.id, 'pdf')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 min-h-[40px] text-xs font-semibold text-white hover:bg-slate-800"
              >
                <FileText className="h-3.5 w-3.5" />
                PDF
              </button>
              <button
                onClick={() => exportReport(r.id, 'xlsx')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-2 min-h-[40px] text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const AuditTrailView: React.FC<{ bundle: FinanceBundle }> = ({ bundle }) => {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bundle.auditLogs.filter((l) => {
      if (!q) return true;
      return (
        (l.actor_email || '').toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.entity_type.toLowerCase().includes(q) ||
        (l.reason || '').toLowerCase().includes(q)
      );
    });
  }, [bundle.auditLogs, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Immutable Audit Trail</h2>
          <p className="text-sm text-slate-600">
            Append-only forensic log of financial approvals, journal postings, reversals, and policy changes.
          </p>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search actor, action, entity..."
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs w-full sm:w-64"
        />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Timestamp</th>
                <th className="px-4 py-3 font-semibold">Actor</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">Action</th>
                <th className="px-4 py-3 font-semibold">Entity</th>
                <th className="px-4 py-3 font-semibold">Reason / Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No audit entries recorded yet.
                  </td>
                </tr>
              ) : (
                filtered.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">
                      {new Date(a.created_at).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{a.actor_email || 'System'}</td>
                    <td className="px-4 py-2.5 uppercase text-slate-600">{a.actor_role || '—'}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-orange-700">{a.action}</td>
                    <td className="px-4 py-2.5 text-slate-700">{a.entity_type}</td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-md truncate">{a.reason || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

interface FinanceSettingsViewProps {
  bundle: FinanceBundle;
  userId: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export const FinanceSettingsView: React.FC<FinanceSettingsViewProps> = ({
  bundle,
  userId,
  onRefresh,
  onToast,
}) => {
  const s = bundle.settings;
  const [activeFY, setActiveFY] = useState(
    s?.active_financial_year || getCurrentFinancialYear(Number(s?.financial_year_start_month) || 4)
  );
  const [fyStartMonth, setFyStartMonth] = useState(String(s?.financial_year_start_month ?? 4));
  const [policy, setPolicy] = useState<'voluntary' | 'fixed_optional_waiver' | 'mandatory'>(
    s?.contribution_policy || 'voluntary'
  );
  const [monthlyAmt, setMonthlyAmt] = useState(String(s?.default_monthly_contribution ?? 100));
  const [freq, setFreq] = useState<'monthly' | 'quarterly' | 'annual' | 'one_time'>(
    s?.contribution_frequency || 'monthly'
  );
  const [dualEnabled, setDualEnabled] = useState(s?.enable_dual_approver ?? true);
  const [threshold, setThreshold] = useState(String(s?.second_approver_threshold ?? 25000));
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    if (!s) return;
    setActiveFY(s.active_financial_year || getCurrentFinancialYear(Number(s.financial_year_start_month) || 4));
    setFyStartMonth(String(s.financial_year_start_month ?? 4));
    setPolicy(s.contribution_policy || 'voluntary');
    setMonthlyAmt(String(s.default_monthly_contribution ?? 100));
    setFreq(s.contribution_frequency || 'monthly');
    setDualEnabled(s.enable_dual_approver ?? true);
    setThreshold(String(s.second_approver_threshold ?? 25000));
  }, [s]);

  const [newIncCat, setNewIncCat] = useState('');
  const [newExpCat, setNewExpCat] = useState('');

  const [profiles, setProfiles] = useState<Array<{ id: string; full_name: string; email: string; membershipNumber?: string }>>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [assignRole, setAssignRole] = useState<FinanceRole>('financial_officer');
  const [copiedSql, setCopiedSql] = useState(false);

  const handleCopyFinanceSql = async () => {
    try {
      const res = await fetch('/api/finance-schema-sql');
      if (!res.ok) throw new Error('Unable to load Finance SQL schema.');
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setCopiedSql(true);
      onToast('Copied updated Finance SQL schema. Paste and run it in Supabase SQL Editor.');
      setTimeout(() => setCopiedSql(false), 3000);
    } catch (err: any) {
      onToast(err?.message || 'Failed to copy Finance SQL.', true);
    }
  };

  React.useEffect(() => {
    adminUsersService
      .getAllUsers()
      .then((users) => {
        setProfiles(
          users.map((u: any) => ({
            id: u.id,
            full_name: u.name || u.email,
            email: u.email,
            membershipNumber: u.membershipNumber || '',
          }))
        );
      })
      .catch(() => {});
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!s) return;
    setSavingSettings(true);
    try {
      await financeService.updateSettings(
        s.id,
        {
          active_financial_year: activeFY.trim(),
          financial_year_start_month: Number(fyStartMonth) || 4,
          contribution_policy: policy,
          default_monthly_contribution: Number(monthlyAmt) || 0,
          contribution_frequency: freq,
          enable_dual_approver: dualEnabled,
          second_approver_threshold: Number(threshold) || 25000,
        },
        userId
      );
      await onRefresh();
      onToast('Finance settings updated.');
    } catch (err: any) {
      onToast(err?.message || 'Unable to update settings.', true);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddCategory = async (kind: 'income' | 'expense') => {
    const val = kind === 'income' ? newIncCat.trim() : newExpCat.trim();
    if (!val) return;
    try {
      await financeService.addCategory(kind, val);
      if (kind === 'income') setNewIncCat('');
      else setNewExpCat('');
      await onRefresh();
      onToast(`${kind === 'income' ? 'Income' : 'Expense'} category added.`);
    } catch (err: any) {
      onToast(err?.message || 'Failed to add category.', true);
    }
  };

  const handleAssignRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfileId) return;
    if (selectedProfileId === userId) {
      onToast('Administrators cannot modify their own finance role.', true);
      return;
    }
    try {
      await financeService.assignFinanceRole(selectedProfileId, assignRole, userId);
      setSelectedProfileId('');
      await onRefresh();
      onToast('Finance role assigned.');
    } catch (err: any) {
      onToast(err?.message || 'Failed to assign finance role.', true);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Finance Governance & Settings</h2>
        <p className="text-sm text-slate-600">
          Configure financial year, contribution policy, dual-approver limits, categories, and finance officers.
        </p>
      </div>

      {/* Organization & Policy Form */}
      <form onSubmit={handleSaveSettings} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
          <SettingsIcon className="h-4 w-4 text-orange-600" />
          <h3 className="text-sm font-bold text-slate-900">Financial Year, Contributions & Approval Controls</h3>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Active Financial Year</label>
            <input
              value={activeFY}
              onChange={(e) => setActiveFY(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Cycle: {getFinancialYearRangeLabel(activeFY, Number(fyStartMonth) || 4)}
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Financial Year Start Month</label>
            <select
              value={fyStartMonth}
              onChange={(e) => setFyStartMonth(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="4">April (Indian FY: Apr – Mar)</option>
              <option value="1">January (Calendar Year: Jan – Dec)</option>
              <option value="2">February (Feb – Jan)</option>
              <option value="3">March (Mar – Feb)</option>
              <option value="5">May (May – Apr)</option>
              <option value="6">June (Jun – May)</option>
              <option value="7">July (Jul – Jun)</option>
              <option value="8">August (Aug – Jul)</option>
              <option value="9">September (Sep – Aug)</option>
              <option value="10">October (Oct – Sep)</option>
              <option value="11">November (Nov – Oct)</option>
              <option value="12">December (Dec – Nov)</option>
            </select>
            <p className="mt-1 text-[11px] text-slate-500">
              Used to auto-compute Financial Year from Date Received &amp; Payment Date.
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Contribution Policy</label>
            <select
              value={policy}
              onChange={(e) => setPolicy(e.target.value as any)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="voluntary">Voluntary (No automatic debt)</option>
              <option value="fixed_optional_waiver">Fixed Expected (Optional waiver)</option>
              <option value="mandatory">Mandatory Dues</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Suggested Contribution (₹)</label>
            <input
              type="number"
              min="0"
              value={monthlyAmt}
              onChange={(e) => setMonthlyAmt(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Contribution Frequency</label>
            <select
              value={freq}
              onChange={(e) => setFreq(e.target.value as any)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
              <option value="one_time">One-Time</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Dual-Approver Threshold (₹)</label>
            <input
              type="number"
              min="0"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={dualEnabled}
                onChange={(e) => setDualEnabled(e.target.checked)}
              />
              Enable Dual-Approver Rule Above Threshold
            </label>
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSettings}
            className="w-full sm:w-auto rounded-lg bg-orange-600 px-4 py-2 min-h-[42px] text-xs font-semibold text-white hover:bg-orange-700"
          >
            {savingSettings ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Finance Role Management */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
          <Shield className="h-4 w-4 text-orange-600" />
          <h3 className="text-sm font-bold text-slate-900">Assign Financial Approval Authorities &amp; Officers</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-3">
          <div>
            <span className="font-bold text-orange-700">Financial Approval Authority (Finance Admin):</span>{' '}
            <span className="text-slate-600">Approves, returns, or rejects income, expenses &amp; transfers; cannot self-approve.</span>
          </div>
          <div>
            <span className="font-bold text-emerald-700">Financial Officer / Treasurer (Maker):</span>{' '}
            <span className="text-slate-600">Records donations, submits expenses, records approved payments &amp; reconciles bank rows.</span>
          </div>
          <div>
            <span className="font-bold text-slate-700">Member Viewer:</span>{' '}
            <span className="text-slate-600">Read-only access to published transparency dashboards &amp; personal receipts.</span>
          </div>
        </div>
        <form onSubmit={handleAssignRole} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <select
            required
            value={selectedProfileId}
            onChange={(e) => setSelectedProfileId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 min-h-[42px] text-sm"
          >
            <option value="">Select Approved Member / Admin ({profiles.length})...</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name || p.email} {p.membershipNumber ? `(${p.membershipNumber}) ` : ''}— {p.email}
              </option>
            ))}
          </select>
          <select
            value={assignRole}
            onChange={(e) => setAssignRole(e.target.value as FinanceRole)}
            className="rounded-lg border border-slate-300 px-3 py-2 min-h-[42px] text-sm"
          >
            <option value="financial_officer">Financial Officer / Treasurer (Maker)</option>
            <option value="finance_admin">Financial Approval Authority (Finance Admin)</option>
            <option value="member_viewer">Member Viewer (Transparency Read-Only)</option>
          </select>
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 min-h-[42px] text-xs font-semibold text-white hover:bg-slate-800"
          >
            Assign Finance Role
          </button>
        </form>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">User</th>
                <th className="px-3 py-2 font-semibold">Email</th>
                <th className="px-3 py-2 font-semibold">Finance Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bundle.financeRoles.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-medium text-slate-900">{r.full_name || 'Member'}</td>
                  <td className="px-3 py-2 text-slate-600">{r.email || r.user_id}</td>
                  <td className="px-3 py-2 font-semibold text-orange-700">
                    {r.role === 'finance_admin'
                      ? 'Financial Approval Authority (Finance Admin)'
                      : r.role === 'financial_officer'
                      ? 'Financial Officer / Treasurer'
                      : 'Member Viewer'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Custom Income & Expense Categories */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Income Categories ({bundle.incomeCategories.length})</h3>
          <div className="flex gap-2">
            <input
              value={newIncCat}
              onChange={(e) => setNewIncCat(e.target.value)}
              placeholder="New income category..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => handleAddCategory('income')}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {bundle.incomeCategories.map((c) => (
              <span key={c.id} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700">
                {c.name}
              </span>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Expense Categories ({bundle.expenseCategories.length})</h3>
          <div className="flex gap-2">
            <input
              value={newExpCat}
              onChange={(e) => setNewExpCat(e.target.value)}
              placeholder="New expense category..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={() => handleAddCategory('expense')}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {bundle.expenseCategories.map((c) => (
              <span key={c.id} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700">
                {c.name}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Database Schema & RLS Sync */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-orange-600" />
            <h3 className="text-sm font-bold text-slate-900">Database Schema &amp; RLS Sync</h3>
          </div>
          <p className="text-xs text-slate-600">
            Keep your Supabase database functions, atomic ledger RPCs, and Row-Level Security policies up to date by running the latest migration SQL in your Supabase SQL Editor.
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopyFinanceSql}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 px-4 py-2 min-h-[42px] text-xs font-semibold text-white whitespace-nowrap shrink-0"
        >
          {copiedSql ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          <span>{copiedSql ? 'Copied Finance SQL' : 'Copy Updated Finance SQL'}</span>
        </button>
      </div>
    </div>
  );
};
