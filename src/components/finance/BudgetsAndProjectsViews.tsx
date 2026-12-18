import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collectAvailableFinancialYears,
  FinanceBundle,
  financeService,
  getLocalDateISO,
} from '../../services/financeService';
import { getCurrentFinancialYear } from '../../../types';
import { Budget, FinanceProject, FinanceRole } from '../../types/finance';
import { formatDateIN, formatINR } from '../../utils/financeExports';
import { Plus, X, FolderKanban, PieChart, CheckCircle2, ExternalLink } from 'lucide-react';

interface BudgetsViewProps {
  bundle: FinanceBundle;
  role: FinanceRole;
  userId: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export const BudgetsView: React.FC<BudgetsViewProps> = ({
  bundle,
  role,
  userId,
  onRefresh,
  onToast,
}) => {
  const isAdmin = role === 'finance_admin';
  const fyStartMonth = Number(bundle.settings?.financial_year_start_month) || 4;
  const defaultActiveFY = bundle.settings?.active_financial_year || getCurrentFinancialYear(fyStartMonth);
  const [selectedFY, setSelectedFY] = useState<string>(defaultActiveFY);
  const hasManualSelectedFYRef = useRef(false);
  const [expandedBudgetId, setExpandedBudgetId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [finYear, setFinYear] = useState(defaultActiveFY);
  const hasManualModalFYRef = useRef(false);
  const [fundId, setFundId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [notes, setNotes] = useState('');
  const [lineItems, setLineItems] = useState<
    Array<{ expense_category_id: string; line_title: string; planned_amount: string; notes: string }>
  >([{ expense_category_id: '', line_title: '', planned_amount: '', notes: '' }]);

  useEffect(() => {
    if (!hasManualSelectedFYRef.current) {
      setSelectedFY(defaultActiveFY);
    }
    if (!hasManualModalFYRef.current) {
      setFinYear(defaultActiveFY);
    }
  }, [defaultActiveFY]);

  const availableFYs = useMemo(
    () => collectAvailableFinancialYears(bundle, [selectedFY, finYear]),
    [bundle, selectedFY, finYear]
  );

  const paidByBudgetScope = useMemo(() => {
    const map = new Map<string, number>();
    bundle.budgets.forEach((b) => {
      const actual = bundle.expenseTransactions
        .filter((e) => {
          if (e.status !== 'paid') return false;
          if (e.financial_year !== b.financial_year) return false;
          if (b.project_id && e.project_id !== b.project_id) return false;
          if (b.fund_id && e.fund_id !== b.fund_id) return false;
          return true;
        })
        .reduce((s, e) => s + (e.amount_paid ?? e.amount_requested), 0);
      map.set(b.id, actual);
    });
    return map;
  }, [bundle.budgets, bundle.expenseTransactions]);

  const visibleBudgets = useMemo(() => {
    return bundle.budgets.filter((b) => selectedFY === 'All' || b.financial_year === selectedFY);
  }, [bundle.budgets, selectedFY]);

  const addLineRow = () => {
    setLineItems((prev) => [...prev, { expense_category_id: '', line_title: '', planned_amount: '', notes: '' }]);
  };

  const removeLineRow = (idx: number) => {
    setLineItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const handleCreateBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = lineItems
      .filter((l) => l.line_title.trim() && Number(l.planned_amount) > 0)
      .map((l) => ({
        expense_category_id: l.expense_category_id,
        line_title: l.line_title.trim(),
        planned_amount: Number(l.planned_amount),
        notes: l.notes.trim() || undefined,
      }));
    if (!title.trim() || validLines.length === 0) {
      onToast('Provide a budget title and at least one line item with a valid amount.', true);
      return;
    }
    setSaving(true);
    try {
      await financeService.createBudget({
        title,
        financial_year: finYear,
        fund_id: fundId || null,
        project_id: projectId || null,
        notes,
        userId,
        items: validLines,
      });
      setShowCreateModal(false);
      setTitle('');
      setNotes('');
      setLineItems([{ expense_category_id: '', line_title: '', planned_amount: '', notes: '' }]);
      await onRefresh();
      onToast('Financial budget created and approved.');
    } catch (err: any) {
      onToast(err?.message || 'Unable to create budget.', true);
    } finally {
      setSaving(false);
    }
  };

  const totalPlanned = visibleBudgets.reduce((s, b) => s + b.total_amount, 0);
  const totalActual = visibleBudgets.reduce((s, b) => s + (paidByBudgetScope.get(b.id) || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Budget & Financial Planning</h2>
          <p className="text-sm text-slate-600">
            Track annual and project-level budget plans against real paid expenditure.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selectedFY}
            onChange={(e) => {
              hasManualSelectedFYRef.current = true;
              setSelectedFY(e.target.value);
            }}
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
            <button
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700"
            >
              <Plus className="h-4 w-4" />
              New Budget Plan
            </button>
          )}
        </div>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Planned Budget</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{formatINR(totalPlanned)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Actual Paid Against Budgets</p>
          <p className="mt-1 text-2xl font-bold text-orange-700 tabular-nums">{formatINR(totalActual)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Remaining Variance</p>
          <p
            className={`mt-1 text-2xl font-bold tabular-nums ${
              totalPlanned - totalActual < 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {formatINR(totalPlanned - totalActual)}
          </p>
        </div>
      </div>

      {/* Budget list */}
      <div className="space-y-3">
        {visibleBudgets.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
            <PieChart className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700">No budgets recorded for this filter.</p>
            {isAdmin && (
              <p className="mt-1 text-xs text-slate-500">Create a budget plan to monitor category-wise spending.</p>
            )}
          </div>
        ) : (
          visibleBudgets.map((b: Budget) => {
            const actual = paidByBudgetScope.get(b.id) || 0;
            const pct = b.total_amount > 0 ? Math.min(100, Math.round((actual / b.total_amount) * 100)) : 0;
            const isExpanded = expandedBudgetId === b.id;

            return (
              <div key={b.id} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div
                  onClick={() => setExpandedBudgetId(isExpanded ? null : b.id)}
                  className="cursor-pointer p-4 hover:bg-slate-50 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-500">{b.budget_code}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        FY {b.financial_year}
                      </span>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 uppercase">
                        {b.status}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-slate-900">{b.title}</h3>
                    <p className="text-xs text-slate-500">
                      {b.fund_name ? `Fund: ${b.fund_name}` : 'All Funds'} •{' '}
                      {b.project_name ? `Project: ${b.project_name}` : 'General Operations'}
                    </p>
                  </div>

                  <div className="sm:w-72">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="text-slate-600 tabular-nums">
                        Utilized: {formatINR(actual)} / {formatINR(b.total_amount)}
                      </span>
                      <span className={pct > 95 ? 'text-rose-700' : 'text-slate-800'}>{pct}%</span>
                    </div>
                    <div className="mt-1.5 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${pct > 95 ? 'bg-rose-600' : 'bg-orange-600'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-200 bg-slate-50/70 p-4">
                    <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                      Budget Line Items ({b.items?.length || 0})
                    </h4>
                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="min-w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Line Item</th>
                            <th className="px-3 py-2 font-semibold">Expense Category</th>
                            <th className="px-3 py-2 font-semibold text-right">Planned</th>
                            <th className="px-3 py-2 font-semibold text-right">Actual Paid</th>
                            <th className="px-3 py-2 font-semibold text-right">Variance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(b.items || []).map((item) => {
                            const lineActual = item.expense_category_id
                              ? bundle.expenseTransactions
                                  .filter(
                                    (e) =>
                                      e.status === 'paid' &&
                                      e.financial_year === b.financial_year &&
                                      e.expense_category_id === item.expense_category_id &&
                                      (!b.project_id || e.project_id === b.project_id) &&
                                      (!b.fund_id || e.fund_id === b.fund_id)
                                  )
                                  .reduce((s, e) => s + (e.amount_paid ?? e.amount_requested), 0)
                              : 0;
                            const variance = item.planned_amount - lineActual;
                            return (
                              <tr key={item.id}>
                                <td className="px-3 py-2 font-medium text-slate-800">{item.line_title}</td>
                                <td className="px-3 py-2 text-slate-600">{item.expense_category_name || 'General'}</td>
                                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                  {formatINR(item.planned_amount)}
                                </td>
                                <td className="px-3 py-2 text-right text-orange-700 tabular-nums">
                                  {formatINR(lineActual)}
                                </td>
                                <td
                                  className={`px-3 py-2 text-right font-semibold tabular-nums ${
                                    variance < 0 ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  {formatINR(variance)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {b.notes && <p className="mt-2 text-xs text-slate-600">Notes: {b.notes}</p>}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Create Budget Modal */}
      {showCreateModal && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-lg font-bold text-slate-900">Create Budget Plan</h3>
              <button onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateBudget} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">Budget Title *</label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. FY 2026-27 Village Drinking Water & Youth Budget"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Financial Year *</label>
                  <input
                    required
                    value={finYear}
                    onChange={(e) => {
                      hasManualModalFYRef.current = true;
                      setFinYear(e.target.value);
                    }}
                    placeholder={defaultActiveFY}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Fund Scope (Optional)</label>
                  <select
                    value={fundId}
                    onChange={(e) => setFundId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">All Funds</option>
                    {bundle.funds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">Project Scope (Optional)</label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">General Organization Budget</option>
                    {bundle.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-slate-700">Line Items *</label>
                  <button
                    type="button"
                    onClick={addLineRow}
                    className="text-xs font-semibold text-orange-600 hover:text-orange-700"
                  >
                    + Add Line Item
                  </button>
                </div>
                <div className="space-y-2">
                  {lineItems.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 sm:p-0 bg-slate-50 sm:bg-transparent rounded-lg">
                      <input
                        placeholder="Item title"
                        value={row.line_title}
                        onChange={(e) =>
                          setLineItems((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, line_title: e.target.value } : r))
                          )
                        }
                        className="sm:col-span-4 rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      />
                      <select
                        value={row.expense_category_id}
                        onChange={(e) =>
                          setLineItems((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, expense_category_id: e.target.value } : r))
                          )
                        }
                        className="sm:col-span-4 rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white"
                      >
                        <option value="">Category...</option>
                        {bundle.expenseCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <div className="sm:col-span-4 flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          placeholder="Amount ₹"
                          value={row.planned_amount}
                          onChange={(e) =>
                            setLineItems((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, planned_amount: e.target.value } : r))
                            )
                          }
                          className="flex-1 rounded-lg border border-slate-300 px-2.5 py-2 text-xs tabular-nums bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => removeLineRow(idx)}
                          className="p-2 text-slate-400 hover:text-rose-600 text-center shrink-0"
                          aria-label="Remove line item"
                        >
                          <X className="h-4 w-4 mx-auto" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Budget'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

interface ProjectTrackingViewProps {
  bundle: FinanceBundle;
  role: FinanceRole;
  userId: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export const ProjectTrackingView: React.FC<ProjectTrackingViewProps> = ({
  bundle,
  role,
  userId,
  onRefresh,
  onToast,
}) => {
  const isAdmin = role === 'finance_admin';
  const [selectedProject, setSelectedProject] = useState<FinanceProject | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [objectives, setObjectives] = useState('');
  const [approvedBudget, setApprovedBudget] = useState('');
  const [fundingFundId, setFundingFundId] = useState('');
  const [startDate, setStartDate] = useState(getLocalDateISO());
  const [expectedDate, setExpectedDate] = useState('');
  const [status, setStatus] = useState<FinanceProject['status']>('active');

  const [completionUrl, setCompletionUrl] = useState('');

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || Number(approvedBudget) <= 0) {
      onToast('Project name and positive approved budget are required.', true);
      return;
    }
    setSaving(true);
    try {
      await financeService.createProject({
        name,
        description,
        objectives,
        approved_budget: Number(approvedBudget),
        funding_fund_id: fundingFundId || null,
        start_date: startDate,
        expected_completion_date: expectedDate || undefined,
        status,
        userId,
      });
      setShowNewModal(false);
      setName('');
      setDescription('');
      setObjectives('');
      setApprovedBudget('');
      await onRefresh();
      onToast('Development project created.');
    } catch (err: any) {
      onToast(err?.message || 'Unable to create project.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateStatus = async (project: FinanceProject, nextStatus: FinanceProject['status']) => {
    try {
      await financeService.updateProjectStatus(project.id, nextStatus, completionUrl || undefined);
      await onRefresh();
      onToast(`Project marked as ${nextStatus.replace('_', ' ')}.`);
      setSelectedProject(null);
      setCompletionUrl('');
    } catch (err: any) {
      onToast(err?.message || 'Failed to update project status.', true);
    }
  };

  const projectExpenses = useMemo(() => {
    if (!selectedProject) return [];
    return bundle.expenseTransactions.filter((e) => e.project_id === selectedProject.id);
  }, [bundle.expenseTransactions, selectedProject]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Project-wise Financial Tracking</h2>
          <p className="text-sm text-slate-600">
            Monitor approved budgets, actual paid expenditure, and remaining funds across PHDY village works.
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700"
          >
            <Plus className="h-4 w-4" />
            New Development Project
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {bundle.projects.length === 0 ? (
          <div className="col-span-full rounded-xl border border-slate-200 bg-white p-10 text-center">
            <FolderKanban className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700">No development projects found yet.</p>
          </div>
        ) : (
          bundle.projects.map((p) => {
            const pct =
              p.approved_budget > 0 ? Math.min(100, Math.round((p.total_expenditure / p.approved_budget) * 100)) : 0;
            return (
              <div
                key={p.id}
                onClick={() => {
                  setSelectedProject(p);
                  setCompletionUrl(p.completion_report_url || '');
                }}
                className="cursor-pointer rounded-xl border border-slate-200 bg-white p-4 sm:p-5 hover:border-orange-300 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-500">{p.project_code}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          p.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : p.status === 'active'
                            ? 'bg-blue-50 text-blue-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {p.status.replace('_', ' ')}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-slate-900">{p.name}</h3>
                    {p.description && <p className="mt-1 text-xs text-slate-600 line-clamp-2">{p.description}</p>}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 xs:grid-cols-3 sm:grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs">
                  <div>
                    <span className="text-slate-500">Approved Budget</span>
                    <p className="font-bold text-slate-900 tabular-nums">{formatINR(p.approved_budget)}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Spent (Paid)</span>
                    <p className="font-bold text-orange-700 tabular-nums">{formatINR(p.total_expenditure)}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Remaining</span>
                    <p
                      className={`font-bold tabular-nums ${
                        p.remaining_budget < 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatINR(p.remaining_budget)}
                    </p>
                  </div>
                </div>

                <div className="mt-3">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-600 mb-1">
                    <span>Budget Utilization</span>
                    <span>{pct}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pct > 95 ? 'bg-rose-600' : 'bg-orange-600'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
                  <span>Fund: {p.funding_fund_name || 'General Pool'}</span>
                  <span>
                    {p.start_date ? `Started ${formatDateIN(p.start_date)}` : ''}
                    {p.expected_completion_date ? ` • Target ${formatDateIN(p.expected_completion_date)}` : ''}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Project Detail & Expense Drilldown Modal */}
      {selectedProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-4 sm:p-6 shadow-xl border border-slate-200">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <span className="font-mono text-xs font-semibold text-slate-500">{selectedProject.project_code}</span>
                <h3 className="text-lg font-bold text-slate-900">{selectedProject.name}</h3>
              </div>
              <button onClick={() => setSelectedProject(null)} className="text-slate-400 hover:text-slate-700 p-1">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {selectedProject.objectives && (
                <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">Objectives:</span> {selectedProject.objectives}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 p-3">
                  <span className="text-slate-500">Approved Budget</span>
                  <p className="text-base font-bold text-slate-900 tabular-nums">
                    {formatINR(selectedProject.approved_budget)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <span className="text-slate-500">Total Paid</span>
                  <p className="text-base font-bold text-orange-700 tabular-nums">
                    {formatINR(selectedProject.total_expenditure)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <span className="text-slate-500">Remaining Budget</span>
                  <p className="text-base font-bold text-emerald-700 tabular-nums">
                    {formatINR(selectedProject.remaining_budget)}
                  </p>
                </div>
              </div>

              {selectedProject.completion_report_url && (
                <a
                  href={selectedProject.completion_report_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-600 hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  View Project Completion Report
                </a>
              )}

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Project Expenditure Transactions ({projectExpenses.length})
                </h4>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="min-w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Expense #</th>
                        <th className="px-3 py-2 font-semibold">Date</th>
                        <th className="px-3 py-2 font-semibold">Vendor / Purpose</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {projectExpenses.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                            No expenses linked to this project yet.
                          </td>
                        </tr>
                      ) : (
                        projectExpenses.map((e) => (
                          <tr key={e.id}>
                            <td className="px-3 py-2 font-mono">{e.expense_number}</td>
                            <td className="px-3 py-2">{formatDateIN(e.payment_date || e.expense_date)}</td>
                            <td className="px-3 py-2">
                              <div className="font-medium text-slate-900">{e.vendor_name}</div>
                              <div className="text-[11px] text-slate-500">{e.purpose}</div>
                            </td>
                            <td className="px-3 py-2 uppercase font-semibold">{e.status}</td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">
                              {formatINR(e.amount_paid ?? e.amount_requested)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {isAdmin && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <p className="text-xs font-bold text-slate-800">Admin Project Status Controls</p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      value={completionUrl}
                      onChange={(e) => setCompletionUrl(e.target.value)}
                      placeholder="Optional completion report URL (https://...)"
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                    <button
                      onClick={() => handleUpdateStatus(selectedProject, 'completed')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Completed
                    </button>
                    {selectedProject.status !== 'active' && (
                      <button
                        onClick={() => handleUpdateStatus(selectedProject, 'active')}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Set Active
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Project Modal */}
      {showNewModal && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-4 sm:p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-lg font-bold text-slate-900">Create Development Project</h3>
              <button onClick={() => setShowNewModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateProject} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Project Name *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Approved Budget (₹) *</label>
                  <input
                    required
                    type="number"
                    min="1"
                    value={approvedBudget}
                    onChange={(e) => setApprovedBudget(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Primary Funding Fund</label>
                  <select
                    value={fundingFundId}
                    onChange={(e) => setFundingFundId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">General Pool</option>
                    {bundle.funds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Start Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Target Completion</label>
                  <input
                    type="date"
                    value={expectedDate}
                    onChange={(e) => setExpectedDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as FinanceProject['status'])}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="planned">Planned</option>
                  <option value="active">Active</option>
                  <option value="on_hold">On Hold</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Objectives</label>
                <textarea
                  rows={2}
                  value={objectives}
                  onChange={(e) => setObjectives(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
