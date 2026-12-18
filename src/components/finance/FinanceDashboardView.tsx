import React, { useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { FinanceBundle, getMonthNameFromDate } from '../../services/financeService';
import { FinanceFilters, FinanceRole } from '../../types/finance';
import { formatINR } from '../../utils/financeExports';
import { Filter, RotateCcw } from 'lucide-react';

interface Props {
  bundle: FinanceBundle;
  filters: FinanceFilters;
  onFiltersChange: (next: FinanceFilters) => void;
  role: FinanceRole;
}

const FY_MONTHS = [
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
  'January',
  'February',
  'March',
];

const CHART_COLORS = ['#ea580c', '#0f172a', '#16a34a', '#2563eb', '#d97706', '#7c3aed', '#0891b2', '#db2777'];

export const FinanceDashboardView: React.FC<Props> = ({ bundle, filters, onFiltersChange, role }) => {
  const isStaff = role === 'finance_admin' || role === 'financial_officer';

  const availableFYs = useMemo(() => {
    const s = new Set<string>(['2026-27', '2025-26', '2024-25']);
    bundle.incomeTransactions.forEach((i) => i.financial_year && s.add(i.financial_year));
    bundle.expenseTransactions.forEach((e) => e.financial_year && s.add(e.financial_year));
    return Array.from(s).sort((a, b) => b.localeCompare(a));
  }, [bundle]);

  const filteredIncome = useMemo(() => {
    return bundle.incomeTransactions.filter((i) => {
      if (i.approval_status !== 'posted') return false;
      if (filters.financialYear !== 'All' && i.financial_year !== filters.financialYear) return false;
      if (filters.month !== 'All') {
        const m = i.contribution_month || getMonthNameFromDate(i.transaction_date);
        if (m.toLowerCase() !== filters.month.toLowerCase()) return false;
      }
      if (filters.fundId !== 'All' && i.fund_id !== filters.fundId) return false;
      if (filters.projectId !== 'All' && i.project_id !== filters.projectId) return false;
      if (filters.incomeCategoryId !== 'All' && i.income_category_id !== filters.incomeCategoryId) return false;
      return true;
    });
  }, [bundle.incomeTransactions, filters]);

  const filteredExpenses = useMemo(() => {
    return bundle.expenseTransactions.filter((e) => {
      if (e.status !== 'paid') return false;
      if (filters.financialYear !== 'All' && e.financial_year !== filters.financialYear) return false;
      if (filters.month !== 'All') {
        const m = getMonthNameFromDate(e.payment_date || e.expense_date);
        if (m.toLowerCase() !== filters.month.toLowerCase()) return false;
      }
      if (filters.fundId !== 'All' && e.fund_id !== filters.fundId) return false;
      if (filters.projectId !== 'All' && e.project_id !== filters.projectId) return false;
      if (filters.expenseCategoryId !== 'All' && e.expense_category_id !== filters.expenseCategoryId) return false;
      return true;
    });
  }, [bundle.expenseTransactions, filters]);

  // 12 Dynamic KPIs strictly computed from posted/paid records
  const kpis = useMemo(() => {
    const openingFromJournal = bundle.journalEntries
      .filter((je) => je.status === 'posted' && je.source_type === 'opening_balance')
      .filter((je) => filters.financialYear === 'All' || je.financial_year === filters.financialYear)
      .reduce((acc, je) => {
        const cashDebits = (je.lines || [])
          .filter((l) => l.account_type === 'asset')
          .reduce((s, l) => s + l.debit_amount - l.credit_amount, 0);
        return acc + cashDebits;
      }, 0);

    const bankOpening = bundle.bankAccounts.reduce((s, b) => s + (Number(b.opening_balance) || 0), 0);
    const totalOpeningBalance = openingFromJournal + bankOpening;

    const totalIncome = filteredIncome.reduce((s, i) => s + i.amount, 0);
    const totalExpenditure = filteredExpenses.reduce((s, e) => s + (e.amount_paid ?? e.amount_requested), 0);

    const cashIn = filteredIncome.filter((i) => i.payment_mode === 'Cash').reduce((s, i) => s + i.amount, 0);
    const cashOut = filteredExpenses
      .filter((e) => e.payment_mode === 'Cash')
      .reduce((s, e) => s + (e.amount_paid ?? e.amount_requested), 0);
    const availableCashBalance = cashIn - cashOut;

    const bankIn = filteredIncome.filter((i) => i.payment_mode !== 'Cash').reduce((s, i) => s + i.amount, 0);
    const bankOut = filteredExpenses
      .filter((e) => e.payment_mode !== 'Cash')
      .reduce((s, e) => s + (e.amount_paid ?? e.amount_requested), 0);
    const availableBankBalance = totalOpeningBalance + (bankIn - bankOut);

    const relevantFunds =
      filters.fundId === 'All' ? bundle.funds : bundle.funds.filter((f) => f.id === filters.fundId);
    const totalFundsAllocated = relevantFunds.reduce((s, f) => s + f.allocated_amount, 0);
    const totalFundsUtilized = relevantFunds.reduce((s, f) => s + f.utilized_amount, 0);

    const relevantProjects =
      filters.projectId === 'All' ? bundle.projects : bundle.projects.filter((p) => p.id === filters.projectId);
    const remainingProjectBudgets = relevantProjects.reduce((s, p) => s + Math.max(0, p.remaining_budget), 0);

    const pendingIncomeApprovals = bundle.incomeTransactions.filter((i) =>
      ['submitted', 'under_review'].includes(i.approval_status)
    ).length;
    const pendingExpenseApprovals = bundle.expenseTransactions.filter((e) =>
      ['submitted', 'under_review'].includes(e.status)
    ).length;

    const totalMemberContributions = filteredIncome
      .filter((i) => i.is_member_contribution)
      .reduce((s, i) => s + i.amount, 0);
    const totalDonations = filteredIncome
      .filter((i) => !i.is_member_contribution)
      .reduce((s, i) => s + i.amount, 0);

    return {
      totalOpeningBalance,
      totalIncome,
      totalExpenditure,
      availableCashBalance,
      availableBankBalance,
      totalFundsAllocated,
      totalFundsUtilized,
      remainingProjectBudgets,
      pendingIncomeApprovals,
      pendingExpenseApprovals,
      totalMemberContributions,
      totalDonations,
    };
  }, [bundle, filteredIncome, filteredExpenses, filters]);

  // 1. Monthly Income vs Expenditure
  const monthlySeries = useMemo(() => {
    const map = new Map<string, { month: string; income: number; expenditure: number }>();
    FY_MONTHS.forEach((m) => map.set(m, { month: m.slice(0, 3), income: 0, expenditure: 0 }));

    filteredIncome.forEach((i) => {
      const mName = i.contribution_month || getMonthNameFromDate(i.transaction_date);
      const bucket = map.get(mName);
      if (bucket) bucket.income += i.amount;
    });
    filteredExpenses.forEach((e) => {
      const mName = getMonthNameFromDate(e.payment_date || e.expense_date);
      const bucket = map.get(mName);
      if (bucket) bucket.expenditure += e.amount_paid ?? e.amount_requested;
    });
    return Array.from(map.values());
  }, [filteredIncome, filteredExpenses]);

  // 2. Fund-wise Distribution
  const fundDistribution = useMemo(
    () =>
      bundle.funds
        .filter((f) => f.received_amount > 0 || f.utilized_amount > 0 || f.available_balance > 0)
        .map((f) => ({
          name: f.name.length > 16 ? `${f.name.slice(0, 15)}…` : f.name,
          received: f.received_amount,
          utilized: f.utilized_amount,
          available: Math.max(0, f.available_balance),
        })),
    [bundle.funds]
  );

  // 3. Project-wise Budget Utilization
  const projectSeries = useMemo(
    () =>
      bundle.projects.map((p) => ({
        name: p.name.length > 18 ? `${p.name.slice(0, 17)}…` : p.name,
        budget: p.approved_budget,
        spent: p.total_expenditure,
      })),
    [bundle.projects]
  );

  // 4. Income Source Distribution
  const incomeSourcePie = useMemo(() => {
    const m = new Map<string, number>();
    filteredIncome.forEach((i) => {
      const label = i.income_category_name || (i.is_member_contribution ? 'Member Contributions' : 'Donations');
      m.set(label, (m.get(label) || 0) + i.amount);
    });
    return Array.from(m.entries()).map(([name, value]) => ({ name, value }));
  }, [filteredIncome]);

  // 5. Expense Category Distribution
  const expenseCategorySeries = useMemo(() => {
    const m = new Map<string, number>();
    filteredExpenses.forEach((e) => {
      const label = e.expense_category_name || 'General';
      m.set(label, (m.get(label) || 0) + (e.amount_paid ?? e.amount_requested));
    });
    return Array.from(m.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);
  }, [filteredExpenses]);

  // 6. Year-wise Financial Comparison (unfiltered by FY so comparison is meaningful)
  const yearComparisonSeries = useMemo(() => {
    const map = new Map<string, { year: string; income: number; expenditure: number }>();
    bundle.incomeTransactions
      .filter((i) => i.approval_status === 'posted')
      .forEach((i) => {
        const y = i.financial_year || '2025-26';
        if (!map.has(y)) map.set(y, { year: y, income: 0, expenditure: 0 });
        map.get(y)!.income += i.amount;
      });
    bundle.expenseTransactions
      .filter((e) => e.status === 'paid')
      .forEach((e) => {
        const y = e.financial_year || '2025-26';
        if (!map.has(y)) map.set(y, { year: y, income: 0, expenditure: 0 });
        map.get(y)!.expenditure += e.amount_paid ?? e.amount_requested;
      });
    return Array.from(map.values()).sort((a, b) => a.year.localeCompare(b.year));
  }, [bundle.incomeTransactions, bundle.expenseTransactions]);

  // 7. Cash vs Bank Balance
  const cashVsBankData = useMemo(
    () => [
      { name: 'Cash in Hand', balance: Math.max(0, kpis.availableCashBalance) },
      { name: 'Bank Balance', balance: Math.max(0, kpis.availableBankBalance) },
    ],
    [kpis.availableCashBalance, kpis.availableBankBalance]
  );

  const resetFilters = () =>
    onFiltersChange({
      financialYear: 'All',
      month: 'All',
      fundId: 'All',
      projectId: 'All',
      incomeCategoryId: 'All',
      expenseCategoryId: 'All',
    });

  const kpiCards = [
    { label: 'Total Opening Balance', value: formatINR(kpis.totalOpeningBalance), tone: 'text-slate-900' },
    { label: 'Total Income Received', value: formatINR(kpis.totalIncome), tone: 'text-emerald-700' },
    { label: 'Total Expenditure (Paid)', value: formatINR(kpis.totalExpenditure), tone: 'text-rose-700' },
    { label: 'Available Cash Balance', value: formatINR(kpis.availableCashBalance), tone: 'text-slate-900' },
    { label: 'Available Bank Balance', value: formatINR(kpis.availableBankBalance), tone: 'text-orange-700' },
    { label: 'Total Funds Allocated', value: formatINR(kpis.totalFundsAllocated), tone: 'text-slate-900' },
    { label: 'Total Funds Utilized', value: formatINR(kpis.totalFundsUtilized), tone: 'text-slate-900' },
    { label: 'Remaining Project Budgets', value: formatINR(kpis.remainingProjectBudgets), tone: 'text-blue-700' },
    { label: 'Pending Income Approvals', value: String(kpis.pendingIncomeApprovals), tone: 'text-amber-700', hideForMember: true },
    { label: 'Pending Expense Approvals', value: String(kpis.pendingExpenseApprovals), tone: 'text-amber-700', hideForMember: true },
    { label: 'Membership Contributions', value: formatINR(kpis.totalMemberContributions), tone: 'text-emerald-700' },
    { label: 'Total Donations', value: formatINR(kpis.totalDonations), tone: 'text-slate-900' },
  ].filter((c) => isStaff || !c.hideForMember);

  return (
    <div className="space-y-6">
      {/* Multi-Axis Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Filter className="w-4 h-4 text-orange-600 shrink-0" />
            <span>Dashboard Filters (Posted &amp; Paid Ledger)</span>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-semibold text-slate-600 hover:text-orange-600 flex items-center gap-1 whitespace-nowrap min-h-[36px] px-2 rounded-lg border border-slate-200 sm:border-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Filters</span>
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-3">
          <select
            value={filters.financialYear}
            onChange={(e) => onFiltersChange({ ...filters, financialYear: e.target.value })}
            className="px-3 py-2 min-h-[42px] text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="All">All Financial Years</option>
            {availableFYs.map((fy) => (
              <option key={fy} value={fy}>
                FY {fy}
              </option>
            ))}
          </select>

          <select
            value={filters.month}
            onChange={(e) => onFiltersChange({ ...filters, month: e.target.value })}
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="All">All Months</option>
            {FY_MONTHS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={filters.fundId}
            onChange={(e) => onFiltersChange({ ...filters, fundId: e.target.value })}
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="All">All Funds</option>
            {bundle.funds.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <select
            value={filters.projectId}
            onChange={(e) => onFiltersChange({ ...filters, projectId: e.target.value })}
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="All">All Projects</option>
            {bundle.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={filters.incomeCategoryId}
            onChange={(e) => onFiltersChange({ ...filters, incomeCategoryId: e.target.value })}
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="All">All Income Categories</option>
            {bundle.incomeCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={filters.expenseCategoryId}
            onChange={(e) => onFiltersChange({ ...filters, expenseCategoryId: e.target.value })}
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
          >
            <option value="All">All Expense Categories</option>
            {bundle.expenseCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 12 Dynamic KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {kpiCards.map((kpi) => (
          <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4">
            <p className="text-[11px] sm:text-xs font-medium text-slate-500 leading-snug">{kpi.label}</p>
            <p className={`text-base sm:text-2xl font-bold font-mono tabular-nums tracking-tight mt-1 sm:mt-1.5 break-all ${kpi.tone}`}>
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      {/* Visualizations Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        {/* 1. Monthly Income vs Expenditure */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1">Monthly Income vs Expenditure</h3>
          <p className="text-xs text-slate-500 mb-4">Indian Financial Year sequence (April – March)</p>
          <div className="h-56 sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                <Legend />
                <Bar dataKey="income" name="Income" fill="#16a34a" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenditure" name="Expenditure" fill="#ea580c" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 2. Fund-wise Distribution */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1">Fund-wise Distribution</h3>
          <p className="text-xs text-slate-500 mb-4">Received vs utilized and available reserve per fund</p>
          <div className="h-56 sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={fundDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                <Legend />
                <Bar dataKey="available" name="Available" fill="#0f172a" radius={[4, 4, 0, 0]} />
                <Bar dataKey="utilized" name="Utilized" fill="#ea580c" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 3. Project-wise Budget Utilization */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1">Project-wise Budget Utilization</h3>
          <p className="text-xs text-slate-500 mb-4">Approved project budget compared with paid expenditure</p>
          <div className="h-56 sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={projectSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                <Legend />
                <Bar dataKey="budget" name="Approved Budget" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="spent" name="Actual Spent" fill="#16a34a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 4. Income Source Distribution */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1">Income Source Distribution</h3>
          <p className="text-xs text-slate-500 mb-4">Breakdown of inflows by category</p>
          <div className="h-64">
            {incomeSourcePie.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No posted income entries matching selected filters.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={incomeSourcePie}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={82}
                    label={({ name }) => name}
                  >
                    {incomeSourcePie.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* 5. Expense Category Distribution */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1">Expense Category Distribution</h3>
          <p className="text-xs text-slate-500 mb-4">Paid village welfare &amp; operational spend by category</p>
          <div className="h-64">
            {expenseCategorySeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No paid expenditures matching selected filters.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={expenseCategorySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  <Bar dataKey="amount" name="Expenditure" fill="#ea580c" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* 6 & 7. Year-wise Comparison & Cash vs Bank Balance */}
        <div className="grid grid-cols-1 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-1">Year-wise Financial Comparison</h3>
            <p className="text-xs text-slate-500 mb-3">Annual inflow &amp; outflow across financial years</p>
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={yearComparisonSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  <Bar dataKey="income" name="Income" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expenditure" name="Expenditure" fill="#0f172a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-1">Cash vs Bank Balance</h3>
            <p className="text-xs text-slate-500 mb-3">Liquidity split across Petty Cash and Bank Accounts</p>
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cashVsBankData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 11, fill: '#334155' }} />
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  <Bar dataKey="balance" name="Balance" fill="#2563eb" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
