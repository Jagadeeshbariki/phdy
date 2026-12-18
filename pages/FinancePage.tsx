import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../src/auth/AuthProvider';
import { LoggedInUser, Page } from '../App';
import { financeService, FinanceBundle } from '../src/services/financeService';
import { FinanceFilters, FinanceRole, FinanceSectionId } from '../src/types/finance';
import { getCurrentFinancialYear, PHDYResolution } from '../types';
import { membershipService, phdyFundsService } from '../lib/supabaseClient';
import { INITIAL_PHDY_FUNDS } from '../PHDYFundsData';
import { formatINR } from '../src/utils/financeExports';

import { FinanceDashboardView } from '../src/components/finance/FinanceDashboardView';
import { FundsAndTransfersView } from '../src/components/finance/FundsAndTransfersView';
import {
  IncomeAndDonationsView,
  MembershipContributionsView,
} from '../src/components/finance/IncomeAndContributionsViews';
import {
  ApprovalManagementView,
  ExpenditureManagementView,
} from '../src/components/finance/ExpenditureAndApprovalsViews';
import {
  BudgetsView,
  ProjectTrackingView,
} from '../src/components/finance/BudgetsAndProjectsViews';
import {
  BillsAndReceiptsView,
  FinancialLedgerView,
} from '../src/components/finance/LedgerAndDocsViews';
import {
  AuditTrailView,
  BankReconciliationView,
  FinancialReportsView,
  FinanceSettingsView,
} from '../src/components/finance/ReconReportsAuditSettingsViews';

import {
  LayoutDashboard,
  Wallet,
  ArrowDownCircle,
  Users,
  Receipt,
  PieChart,
  CheckSquare,
  BookOpen,
  FolderKanban,
  FileArchive,
  Landmark,
  BarChart3,
  History,
  Settings,
  RefreshCw,
  Copy,
  Check,
  ShieldCheck,
  AlertCircle,
  Menu,
  X,
} from 'lucide-react';

interface FinancePageProps {
  onNavigate: (page: Page) => void;
  loggedInUser: LoggedInUser | null;
}

interface NavConfig {
  id: FinanceSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  allowedRoles: FinanceRole[];
}

const FINANCE_NAV_ITEMS: NavConfig[] = [
  {
    id: 'dashboard',
    label: 'Financial Dashboard',
    icon: LayoutDashboard,
    allowedRoles: ['finance_admin', 'financial_officer', 'member_viewer'],
  },
  {
    id: 'funds',
    label: 'Fund Management',
    icon: Wallet,
    allowedRoles: ['finance_admin', 'financial_officer', 'member_viewer'],
  },
  {
    id: 'income',
    label: 'Income & Donations',
    icon: ArrowDownCircle,
    allowedRoles: ['finance_admin', 'financial_officer', 'member_viewer'],
  },
  {
    id: 'contributions',
    label: 'Membership Contributions',
    icon: Users,
    allowedRoles: ['finance_admin', 'financial_officer', 'member_viewer'],
  },
  {
    id: 'expenditure',
    label: 'Expenditure Management',
    icon: Receipt,
    allowedRoles: ['finance_admin', 'financial_officer', 'member_viewer'],
  },
  {
    id: 'budgets',
    label: 'Budget & Planning',
    icon: PieChart,
    allowedRoles: ['finance_admin', 'financial_officer', 'member_viewer'],
  },
  {
    id: 'approvals',
    label: 'Approval Management',
    icon: CheckSquare,
    allowedRoles: ['finance_admin', 'financial_officer'],
  },
  {
    id: 'ledger',
    label: 'Financial Ledger',
    icon: BookOpen,
    allowedRoles: ['finance_admin', 'financial_officer'],
  },
  {
    id: 'projects',
    label: 'Project-wise Tracking',
    icon: FolderKanban,
    allowedRoles: ['finance_admin', 'financial_officer', 'member_viewer'],
  },
  {
    id: 'documents',
    label: 'Bills & Receipts',
    icon: FileArchive,
    allowedRoles: ['finance_admin', 'financial_officer', 'member_viewer'],
  },
  {
    id: 'reconciliation',
    label: 'Bank Reconciliation',
    icon: Landmark,
    allowedRoles: ['finance_admin', 'financial_officer'],
  },
  {
    id: 'reports',
    label: 'Financial Reports',
    icon: BarChart3,
    allowedRoles: ['finance_admin', 'financial_officer', 'member_viewer'],
  },
  {
    id: 'audit',
    label: 'Audit Trail',
    icon: History,
    allowedRoles: ['finance_admin'],
  },
  {
    id: 'settings',
    label: 'Finance Settings',
    icon: Settings,
    allowedRoles: ['finance_admin'],
  },
];

const EMPTY_BUNDLE: FinanceBundle = {
  schemaReady: false,
  settings: null,
  chartOfAccounts: [],
  fundSources: [],
  funds: [],
  fundAllocations: [],
  fundTransfers: [],
  incomeCategories: [],
  expenseCategories: [],
  projects: [],
  donors: [],
  bankAccounts: [],
  budgets: [],
  incomeTransactions: [],
  expenseTransactions: [],
  attachments: [],
  approvals: [],
  journalEntries: [],
  bankReconciliations: [],
  auditLogs: [],
  approvalLimits: [],
  financeRoles: [],
};

const FinancePage: React.FC<FinancePageProps> = ({ onNavigate }) => {
  const { user, profile, isAdmin, isMember, financeRole } = useAuth();

  const effectiveRole: FinanceRole = useMemo(() => {
    if (financeRole) return financeRole;
    if (isAdmin) return 'finance_admin';
    return 'member_viewer';
  }, [financeRole, isAdmin]);

  const allowedNav = useMemo(
    () => FINANCE_NAV_ITEMS.filter((item) => item.allowedRoles.includes(effectiveRole)),
    [effectiveRole]
  );

  const [activeSection, setActiveSection] = useState<FinanceSectionId>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [bundle, setBundle] = useState<FinanceBundle>(EMPTY_BUNDLE);
  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<any[]>([]);
  const [resolutions, setResolutions] = useState<PHDYResolution[]>([]);

  const [filters, setFilters] = useState<FinanceFilters>({
    financialYear: getCurrentFinancialYear(),
    month: 'All',
    fundId: 'All',
    projectId: 'All',
    incomeCategoryId: 'All',
    expenseCategoryId: 'All',
  });
  const hasManualFyRef = React.useRef(false);

  const handleFiltersChange = useCallback((next: FinanceFilters) => {
    if (next.financialYear !== filters.financialYear) {
      hasManualFyRef.current = true;
    }
    setFilters(next);
  }, [filters.financialYear]);

  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const showToast = useCallback((msg: string, isError?: boolean) => {
    setToast({ msg, isError });
    setTimeout(() => setToast(null), 5000);
  }, []);

  const loadData = useCallback(async () => {
    if (!user || (!isMember && !isAdmin)) return;
    try {
      const [b, mems, resos] = await Promise.all([
        financeService.loadAll(effectiveRole),
        membershipService.getActiveMembers().catch(() => []),
        phdyFundsService.getResolutions().catch(() => []),
      ]);
      setBundle(b);
      setMembers(Array.isArray(mems) ? mems : []);
      setResolutions(Array.isArray(resos) ? (resos as PHDYResolution[]) : []);
    } catch (err: any) {
      showToast(err?.message || 'Unable to load PHDY Finance workspace.', true);
    } finally {
      setLoading(false);
    }
  }, [user, isMember, isAdmin, effectiveRole, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!bundle.schemaReady) return;
    const unsub = financeService.subscribeToRealtime(() => {
      loadData();
    });
    return () => unsub();
  }, [bundle.schemaReady, loadData]);

  // Keep activeSection strictly within permitted sections for role
  useEffect(() => {
    if (!allowedNav.some((n) => n.id === activeSection)) {
      setActiveSection('dashboard');
    }
  }, [allowedNav, activeSection]);

  useEffect(() => {
    if (hasManualFyRef.current || !bundle.settings) return;
    const defaultFY =
      bundle.settings.active_financial_year ||
      getCurrentFinancialYear(bundle.settings.financial_year_start_month || 4);
    if (defaultFY) {
      setFilters((prev) => (prev.financialYear === defaultFY ? prev : { ...prev, financialYear: defaultFY }));
    }
  }, [bundle.settings]);

  const handleCopySql = async () => {
    try {
      const resp = await fetch('/api/finance-schema-sql');
      if (!resp.ok) throw new Error('Unable to fetch SQL script.');
      const text = await resp.text();
      await navigator.clipboard.writeText(text);
      setCopiedSql(true);
      showToast('Copied scripts/phdy_finance_schema.sql to clipboard. Paste & Run in Supabase SQL Editor.');
      setTimeout(() => setCopiedSql(false), 4000);
    } catch (err: any) {
      showToast(err?.message || 'Copy failed. Open scripts/phdy_finance_schema.sql in your repo.', true);
    }
  };

  // Legacy preview summary when 25-table migration hasn't been executed in Supabase yet
  const legacyPreviewTotals = useMemo(() => {
    const credits = INITIAL_PHDY_FUNDS.filter((t) => t.type === 'Credit').reduce((s, t) => s + t.amount, 0);
    const debits = INITIAL_PHDY_FUNDS.filter((t) => t.type === 'Debit').reduce((s, t) => s + t.amount, 0);
    return { credits, debits, balance: credits - debits, count: INITIAL_PHDY_FUNDS.length };
  }, []);

  if (!user || (!isMember && !isAdmin)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <ShieldCheck className="mx-auto h-12 w-12 text-orange-600" />
        <h1 className="mt-4 text-2xl font-bold text-slate-900">Verified Member Access Required</h1>
        <p className="mt-2 text-sm text-slate-600">
          The PHDY Accounts & Financial Transparency workspace is open to verified PHDY members, Financial Officers, and
          Finance Administrators.
        </p>
        <button
          onClick={() => onNavigate('login')}
          className="mt-6 rounded-lg bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-700"
        >
          Sign In to Continue
        </button>
      </div>
    );
  }

  const roleBadgeLabel =
    effectiveRole === 'finance_admin'
      ? 'Finance Admin'
      : effectiveRole === 'financial_officer'
      ? 'Financial Officer'
      : 'Member Transparency View';

  const pendingBadgeCount =
    bundle.incomeTransactions.filter((i) => ['submitted', 'under_review'].includes(i.approval_status)).length +
    bundle.expenseTransactions.filter((e) => ['submitted', 'under_review'].includes(e.status)).length +
    bundle.fundTransfers.filter((t) => t.status === 'submitted').length;

  return (
    <div className="min-h-[calc(100vh-5rem)] bg-slate-50 pb-20 lg:pb-0">
      {/* Top workspace bar */}
      <div className="border-b border-slate-200 bg-white px-3.5 py-3 sm:px-6">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className="rounded-lg border border-slate-200 p-2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-600 lg:hidden shrink-0"
              aria-label="Toggle finance navigation"
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-lg font-bold text-slate-900 truncate">
                PHDY Accounts &amp; Finance
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                {profile?.full_name || user.email} · {roleBadgeLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => loadData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 min-h-[40px] text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden xs:inline sm:inline">Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile horizontal quick module switcher */}
      <div className="lg:hidden border-b border-slate-200 bg-white px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {allowedNav.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setActiveSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 min-h-[38px] text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-orange-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-white' : 'text-slate-500'}`} />
              <span>{item.label}</span>
              {item.id === 'approvals' && pendingBadgeCount > 0 && (
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  active ? 'bg-white text-orange-700' : 'bg-orange-600 text-white'
                }`}>
                  {pendingBadgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Toast alert */}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-5 left-3 right-3 sm:left-auto sm:right-5 z-50 sm:max-w-sm rounded-xl border border-slate-200 bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-lg">
          <div className="flex items-center gap-2">
            <AlertCircle className={`h-4 w-4 shrink-0 ${toast.isError ? 'text-rose-400' : 'text-emerald-400'}`} />
            <span>{toast.msg}</span>
          </div>
        </div>
      )}

      <div className="mx-auto flex max-w-[1440px]">
        {mobileNavOpen && (
          <div
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          />
        )}

        {/* Fixed 260px Left Sidebar (Desktop) + Drawer (Mobile) */}
        <aside
          className={`${
            mobileNavOpen
              ? 'fixed top-[54px] bottom-[58px] left-0 z-50 block w-[270px] overflow-y-auto pb-8 shadow-xl'
              : 'hidden'
          } lg:block lg:static lg:w-[260px] shrink-0 border-r border-slate-200 bg-white p-3`}
        >
          <div className="mb-2 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
            <span>Finance Modules ({allowedNav.length})</span>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <nav className="space-y-0.5">
            {allowedNav.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveSection(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 min-h-[42px] text-left text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-orange-50 text-orange-700'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`h-4 w-4 ${active ? 'text-orange-600' : 'text-slate-500'}`} />
                    {item.label}
                  </span>
                  {item.id === 'approvals' && pendingBadgeCount > 0 && (
                    <span className="rounded-full bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                      {pendingBadgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Workspace Canvas */}
        <main className="min-w-0 flex-1 p-3 sm:p-6">
          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
              Loading PHDY Finance ledger and accounts...
            </div>
          ) : !bundle.schemaReady ? (
            <div className="space-y-6">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-6">
                <h2 className="text-base font-bold text-amber-950">
                  Supabase Finance Schema Initialization Required
                </h2>
                <p className="mt-1 text-xs text-amber-900">
                  The 25 normalized PHDY Finance tables, double-entry triggers, RLS policies, and private storage bucket
                  are ready in <span className="font-mono font-semibold">scripts/phdy_finance_schema.sql</span>. Run
                  that script once in your Supabase SQL Editor to activate live transactions, receipts, budgets, and
                  backfill your existing fund records.
                </p>
                {bundle.schemaError && (
                  <p className="mt-2 font-mono text-[11px] text-amber-800">Details: {bundle.schemaError}</p>
                )}
                {isAdmin && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      onClick={handleCopySql}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      {copiedSql ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                      {copiedSql ? 'Copied SQL Migration!' : 'Copy Finance SQL Migration'}
                    </button>
                    <button
                      onClick={() => loadData()}
                      className="rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Re-check Database
                    </button>
                  </div>
                )}
              </div>

              {/* Safe read-only summary from baseline PHDY records while schema is pending */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium text-slate-500">Baseline Credits (Pre-Migration)</p>
                  <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
                    {formatINR(legacyPreviewTotals.credits)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium text-slate-500">Baseline Withdrawals (Pre-Migration)</p>
                  <p className="mt-1 text-2xl font-bold text-orange-700 tabular-nums">
                    {formatINR(legacyPreviewTotals.debits)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium text-slate-500">Baseline Net Pool</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {formatINR(legacyPreviewTotals.balance)}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <>
              {activeSection === 'dashboard' && (
                <FinanceDashboardView
                  bundle={bundle}
                  filters={filters}
                  onFiltersChange={handleFiltersChange}
                  role={effectiveRole}
                />
              )}

              {activeSection === 'funds' && (
                <FundsAndTransfersView
                  bundle={bundle}
                  role={effectiveRole}
                  userId={user.id}
                  onRefresh={loadData}
                />
              )}

              {activeSection === 'income' && (
                <IncomeAndDonationsView
                  bundle={bundle}
                  role={effectiveRole}
                  userId={user.id}
                  members={members}
                  onRefresh={loadData}
                />
              )}

              {activeSection === 'contributions' && (
                <MembershipContributionsView bundle={bundle} members={members} />
              )}

              {activeSection === 'expenditure' && (
                <ExpenditureManagementView
                  bundle={bundle}
                  role={effectiveRole}
                  userId={user.id}
                  resolutions={resolutions}
                  onRefresh={loadData}
                />
              )}

              {activeSection === 'budgets' && (
                <BudgetsView
                  bundle={bundle}
                  role={effectiveRole}
                  userId={user.id}
                  onRefresh={loadData}
                  onToast={showToast}
                />
              )}

              {activeSection === 'approvals' && (
                <ApprovalManagementView
                  bundle={bundle}
                  role={effectiveRole}
                  userId={user.id}
                  onRefresh={loadData}
                />
              )}

              {activeSection === 'ledger' && (
                <FinancialLedgerView
                  bundle={bundle}
                  role={effectiveRole}
                  onRefresh={loadData}
                  onToast={showToast}
                />
              )}

              {activeSection === 'projects' && (
                <ProjectTrackingView
                  bundle={bundle}
                  role={effectiveRole}
                  userId={user.id}
                  onRefresh={loadData}
                  onToast={showToast}
                />
              )}

              {activeSection === 'documents' && (
                <BillsAndReceiptsView
                  bundle={bundle}
                  role={effectiveRole}
                  userId={user.id}
                  onRefresh={loadData}
                  onToast={showToast}
                />
              )}

              {activeSection === 'reconciliation' && (
                <BankReconciliationView
                  bundle={bundle}
                  userId={user.id}
                  onRefresh={loadData}
                  onToast={showToast}
                />
              )}

              {activeSection === 'reports' && (
                <FinancialReportsView bundle={bundle} role={effectiveRole} />
              )}

              {activeSection === 'audit' && effectiveRole === 'finance_admin' && (
                <AuditTrailView bundle={bundle} />
              )}

              {activeSection === 'settings' && effectiveRole === 'finance_admin' && (
                <FinanceSettingsView
                  bundle={bundle}
                  userId={user.id}
                  onRefresh={loadData}
                  onToast={showToast}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
};

export default FinancePage;
