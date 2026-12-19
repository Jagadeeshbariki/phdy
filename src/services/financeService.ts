import { supabase, isSupabaseConfigured } from '../../lib/supabaseClient';
import {
  BankAccount,
  BankReconciliationRow,
  Budget,
  BudgetItem,
  ChartOfAccount,
  Donor,
  ExpenseTransaction,
  FinanceApprovalLimit,
  FinanceApprovalRecord,
  FinanceAttachment,
  FinanceAuditLog,
  FinanceCategory,
  FinanceProject,
  FinanceRole,
  FinanceSettings,
  FinanceUserRoleRecord,
  FundAllocation,
  FundSource,
  FundSummary,
  FundTransfer,
  IncomeTransaction,
  JournalEntry,
  JournalLine,
  PaymentMode,
} from '../types/finance';
import {
  getCurrentFinancialYear,
  getFinancialYearForDate,
  getLocalDateISO,
  getMonthSequenceForFY,
  getFinancialYearRangeLabel,
} from '../../types';

export { getLocalDateISO, getMonthSequenceForFY, getFinancialYearRangeLabel };

export interface FinanceBundle {
  schemaReady: boolean;
  schemaError?: string;
  settings: FinanceSettings | null;
  chartOfAccounts: ChartOfAccount[];
  fundSources: FundSource[];
  funds: FundSummary[];
  fundAllocations: FundAllocation[];
  fundTransfers: FundTransfer[];
  incomeCategories: FinanceCategory[];
  expenseCategories: FinanceCategory[];
  projects: FinanceProject[];
  donors: Donor[];
  bankAccounts: BankAccount[];
  budgets: Budget[];
  incomeTransactions: IncomeTransaction[];
  expenseTransactions: ExpenseTransaction[];
  attachments: FinanceAttachment[];
  approvals: FinanceApprovalRecord[];
  journalEntries: JournalEntry[];
  bankReconciliations: BankReconciliationRow[];
  auditLogs: FinanceAuditLog[];
  approvalLimits: FinanceApprovalLimit[];
  financeRoles: FinanceUserRoleRecord[];
}

export const getIndianFinancialYear = (dateStr?: string | null, startMonth: number = 4): string => {
  return getFinancialYearForDate(dateStr, startMonth);
};

export const collectAvailableFinancialYears = (bundle: FinanceBundle, extraYears: string[] = []): string[] => {
  const startMonth = Number(bundle.settings?.financial_year_start_month) || 4;
  const s = new Set<string>(['2026-27', '2025-26', '2024-25', getCurrentFinancialYear(startMonth)]);
  if (bundle.settings?.active_financial_year) s.add(bundle.settings.active_financial_year);
  (bundle.settings?.closed_financial_years || []).forEach((fy) => fy && s.add(fy));
  bundle.incomeTransactions.forEach((i) => i.financial_year && s.add(i.financial_year));
  bundle.expenseTransactions.forEach((e) => e.financial_year && s.add(e.financial_year));
  bundle.fundTransfers.forEach((t) => t.financial_year && s.add(t.financial_year));
  bundle.fundAllocations.forEach((a) => a.financial_year && s.add(a.financial_year));
  bundle.budgets.forEach((b) => b.financial_year && s.add(b.financial_year));
  bundle.journalEntries.forEach((je) => je.financial_year && s.add(je.financial_year));
  extraYears.forEach((y) => y && s.add(y));
  return Array.from(s)
    .filter(Boolean)
    .sort((a, b) => b.localeCompare(a));
};

export const getMonthNameFromDate = (dateStr?: string): string => {
  if (!dateStr) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    const d = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
    if (!isNaN(d.getTime())) return d.toLocaleString('en-US', { month: 'long' });
  }
  return dateStr;
};

const isMissingRpcError = (err: any): boolean => {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
};

export const formatFinanceError = (err: any, fallback = 'Operation failed.'): string => {
  const code = String(err?.code || '');
  const msg = String(err?.message || err || fallback);
  const lower = msg.toLowerCase();
  if (code === '42501' || lower.includes('row-level security policy')) {
    return 'Database permission error (RLS): Your Supabase project needs the updated Finance SQL policies. Go to Finance Settings -> Copy Updated Finance SQL and run scripts/phdy_finance_schema.sql in your Supabase SQL Editor.';
  }
  if (code === '23503' || lower.includes('foreign key constraint')) {
    return 'Database profile sync required: Please run the updated scripts/phdy_finance_schema.sql in your Supabase SQL Editor and retry.';
  }
  return msg || fallback;
};

const GENERIC_PAYMENT_REFS = new Set([
  'na',
  'n/a',
  'n.a',
  'n.a.',
  'nil',
  'none',
  'null',
  'no',
  'noref',
  'no ref',
  'no utr',
  'not available',
  'not applicable',
  'pending',
  'unknown',
  'blank',
  'empty',
  'cash',
  'by cash',
  'in cash',
  'cash paid',
  'cash payment',
  'hand',
  'by hand',
  'direct',
  'self',
  'offline',
  'upi',
  'online',
  'bank',
  'bank transfer',
  'neft',
  'rtgs',
  'imps',
  'cheque',
  'check',
  'gpay',
  'google pay',
  'googlepay',
  'phonepe',
  'phone pe',
  'paytm',
  'bhim',
  'other',
  'test',
  'same',
  'paid',
  'done',
  'ok',
  'yes',
]);

export const isGenericPaymentReference = (ref?: string | null): boolean => {
  const trimmed = String(ref ?? '').trim();
  if (!trimmed) return false;
  if (/^[0\-_./\s]+$/.test(trimmed)) return true;
  const collapsed = trimmed.toLowerCase().replace(/\s+/g, ' ');
  return GENERIC_PAYMENT_REFS.has(collapsed);
};

export const normalizePaymentReference = (ref?: string | null): string => {
  const trimmed = String(ref ?? '').trim();
  if (!trimmed) return '';
  if (isGenericPaymentReference(trimmed)) return '';
  return trimmed;
};

export const financeService = {
  async checkSchemaReady(): Promise<{ ready: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { ready: false, error: 'Supabase not configured' };
    try {
      const { error } = await supabase.from('funds').select('id', { count: 'exact', head: true });
      if (error) {
        return { ready: false, error: error.message };
      }
      return { ready: true };
    } catch (e: any) {
      return { ready: false, error: e?.message || 'Schema check failed' };
    }
  },

  async loadAll(role: FinanceRole | null): Promise<FinanceBundle> {
    const empty: FinanceBundle = {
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

    if (!isSupabaseConfigured()) {
      return { ...empty, schemaError: 'Supabase is not configured.' };
    }

    const schemaCheck = await this.checkSchemaReady();
    if (!schemaCheck.ready) {
      return { ...empty, schemaReady: false, schemaError: schemaCheck.error };
    }

    const isStaff = role === 'finance_admin' || role === 'financial_officer';
    const isAdmin = role === 'finance_admin';

    const [
      settingsRes,
      coaRes,
      sourcesRes,
      fundsRes,
      allocRes,
      transfersRes,
      incCatRes,
      expCatRes,
      projRes,
      budgetsRes,
      budgetItemsRes,
      incomeRes,
      expenseRes,
      attachRes,
      limitsRes,
    ] = await Promise.all([
      supabase.from('finance_settings').select('*').limit(1).maybeSingle(),
      supabase.from('chart_of_accounts').select('*').order('account_code'),
      supabase.from('fund_sources').select('*').order('name'),
      supabase.from('v_fund_balances').select('*').order('fund_code'),
      supabase.from('fund_allocations').select('*').order('allocated_at', { ascending: false }),
      supabase.from('fund_transfers').select('*').order('created_at', { ascending: false }),
      supabase.from('income_categories').select('*').order('code'),
      supabase.from('expense_categories').select('*').order('code'),
      supabase.from('v_project_financials').select('*').order('project_code'),
      supabase.from('budgets').select('*').order('created_at', { ascending: false }),
      supabase.from('budget_items').select('*').order('created_at'),
      supabase.from('income_transactions').select('*').order('transaction_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('expense_transactions').select('*').order('expense_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('finance_attachments').select('*').order('created_at', { ascending: false }),
      supabase.from('finance_approval_limits').select('*').order('min_amount'),
    ]);

    const queryErrors = [
      fundsRes.error,
      incomeRes.error,
      expenseRes.error,
      incCatRes.error,
      expCatRes.error,
      projRes.error,
    ].filter(Boolean);
    if (queryErrors.length > 0) {
      console.warn('[Finance loadAll] Query notices:', queryErrors.map((e: any) => e.message));
    }

    // Privileged staff & admin queries (protected by RLS too)
    let donors: Donor[] = [];
    let bankAccounts: BankAccount[] = [];
    let approvals: FinanceApprovalRecord[] = [];
    let journalEntries: JournalEntry[] = [];
    let bankReconciliations: BankReconciliationRow[] = [];
    let auditLogs: FinanceAuditLog[] = [];
    let financeRoles: FinanceUserRoleRecord[] = [];

    if (isStaff) {
      const [donorsRes, banksRes, appRes, jeRes, jlRes, reconRes, rolesRes, profRes] = await Promise.all([
        supabase.from('donors').select('*').order('full_name'),
        supabase.from('bank_accounts').select('*').order('account_label'),
        supabase.from('finance_approvals').select('*').order('created_at', { ascending: false }),
        supabase.from('journal_entries').select('*').order('entry_date', { ascending: false }).order('posted_at', { ascending: false }),
        supabase.from('journal_lines').select('*').order('line_order'),
        supabase.from('bank_reconciliations').select('*').order('statement_date', { ascending: false }),
        supabase.from('finance_user_roles').select('*').order('assigned_at', { ascending: false }),
        supabase.from('profiles').select('id, full_name, email, is_admin, status'),
      ]);
      if (donorsRes.error) console.warn('[Finance donors notice]:', donorsRes.error.message);
      if (banksRes.error) console.warn('[Finance bank_accounts notice]:', banksRes.error.message);
      donors = (donorsRes.data || []) as Donor[];
      bankAccounts = (banksRes.data || []) as BankAccount[];
      approvals = (appRes.data || []) as FinanceApprovalRecord[];
      bankReconciliations = (reconRes.data || []) as BankReconciliationRow[];

      const profMap = new Map<string, any>();
      (profRes.data || []).forEach((p: any) => profMap.set(p.id, p));

      const seenRoleUserIds = new Set<string>();
      financeRoles = (rolesRes.data || []).map((r: any) => {
        seenRoleUserIds.add(r.user_id);
        const p = profMap.get(r.user_id);
        return {
          ...r,
          full_name: p?.full_name || '',
          email: p?.email || '',
        };
      });

      // Ensure portal admins & designated admins appear as active Financial Approval Authorities
      (profRes.data || []).forEach((p: any) => {
        const em = String(p.email || '').toLowerCase().trim();
        const isDesignated = em === 'vyomanautjagadeesh@gmail.com' || em === 'admin@phdy.org';
        if ((p.is_admin || isDesignated) && p.status !== 'blocked' && !seenRoleUserIds.has(p.id)) {
          financeRoles.push({
            id: `admin-${p.id}`,
            user_id: p.id,
            role: 'finance_admin',
            is_active: true,
            assigned_at: '',
            full_name: p.full_name || em.split('@')[0] || 'Administrator',
            email: em,
          });
        }
      });

      const coaMap = new Map<string, ChartOfAccount>();
      (coaRes.data || []).forEach((c: any) => coaMap.set(c.id, c));
      const fundNameMap = new Map<string, string>();
      (fundsRes.data || []).forEach((f: any) => fundNameMap.set(f.id, f.name));

      const linesByJe = new Map<string, JournalLine[]>();
      (jlRes.data || []).forEach((l: any) => {
        const acct = coaMap.get(l.account_id);
        const mappedLine: JournalLine = {
          ...l,
          debit_amount: Number(l.debit_amount) || 0,
          credit_amount: Number(l.credit_amount) || 0,
          account_code: acct?.account_code,
          account_name: acct?.account_name,
          account_type: acct?.account_type,
          fund_name: l.fund_id ? fundNameMap.get(l.fund_id) : undefined,
        };
        const arr = linesByJe.get(l.journal_entry_id) || [];
        arr.push(mappedLine);
        linesByJe.set(l.journal_entry_id, arr);
      });

      const fyStartMonthForJe = Number(settingsRes.data?.financial_year_start_month) || 4;
      journalEntries = (jeRes.data || []).map((je: any) => ({
        ...je,
        financial_year: /^\d{4}-\d{2}-\d{2}/.test(String(je.entry_date || ''))
          ? getIndianFinancialYear(je.entry_date, fyStartMonthForJe)
          : je.financial_year,
        lines: linesByJe.get(je.id) || [],
      }));
    }

    if (isAdmin) {
      const { data: auditData } = await supabase
        .from('finance_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(250);
      auditLogs = (auditData || []) as FinanceAuditLog[];
    }

    // Lookup maps for enriched display
    const fundMap = new Map<string, string>();
    (fundsRes.data || []).forEach((f: any) => fundMap.set(f.id, f.name));
    const incCatMap = new Map<string, string>();
    (incCatRes.data || []).forEach((c: any) => incCatMap.set(c.id, c.name));
    const expCatMap = new Map<string, string>();
    (expCatRes.data || []).forEach((c: any) => expCatMap.set(c.id, c.name));
    const projMap = new Map<string, string>();
    (projRes.data || []).forEach((p: any) => projMap.set(p.id, p.name));

    const budgetItemsByBudget = new Map<string, BudgetItem[]>();
    (budgetItemsRes.data || []).forEach((bi: any) => {
      const mapped: BudgetItem = {
        ...bi,
        planned_amount: Number(bi.planned_amount) || 0,
        expense_category_name: bi.expense_category_id ? expCatMap.get(bi.expense_category_id) : undefined,
      };
      const arr = budgetItemsByBudget.get(bi.budget_id) || [];
      arr.push(mapped);
      budgetItemsByBudget.set(bi.budget_id, arr);
    });

    const budgets: Budget[] = (budgetsRes.data || []).map((b: any) => ({
      ...b,
      total_amount: Number(b.total_amount) || 0,
      fund_name: b.fund_id ? fundMap.get(b.fund_id) : undefined,
      project_name: b.project_id ? projMap.get(b.project_id) : undefined,
      items: budgetItemsByBudget.get(b.id) || [],
    }));

    const funds: FundSummary[] = (fundsRes.data || []).map((f: any) => ({
      ...f,
      allocated_amount: Number(f.allocated_amount) || 0,
      received_amount: Number(f.received_amount) || 0,
      utilized_amount: Number(f.utilized_amount) || 0,
      transfers_in: Number(f.transfers_in) || 0,
      transfers_out: Number(f.transfers_out) || 0,
      available_balance: Number(f.available_balance) || 0,
    }));

    const projects: FinanceProject[] = (projRes.data || []).map((p: any) => ({
      ...p,
      approved_budget: Number(p.approved_budget) || 0,
      total_expenditure: Number(p.total_expenditure) || 0,
      remaining_budget: Number(p.remaining_budget) || 0,
    }));

    const fyStartMonth = Number(settingsRes.data?.financial_year_start_month) || 4;

    const incomeTransactions: IncomeTransaction[] = (incomeRes.data || []).map((i: any) => {
      const hasValidDate = /^\d{4}-\d{2}-\d{2}/.test(String(i.transaction_date || ''));
      // Derive financial_year strictly from Date Received (transaction_date) for all dated records
      const derivedFY =
        hasValidDate && (!i.legacy_tx_id || !i.contribution_month)
          ? getIndianFinancialYear(i.transaction_date, fyStartMonth)
          : i.financial_year || getIndianFinancialYear(i.transaction_date, fyStartMonth);
      return {
        ...i,
        financial_year: derivedFY,
        amount: Number(i.amount) || 0,
        fund_name: fundMap.get(i.fund_id),
        income_category_name: i.income_category_id ? incCatMap.get(i.income_category_id) : undefined,
        project_name: i.project_id ? projMap.get(i.project_id) : undefined,
      };
    });

    const expenseTransactions: ExpenseTransaction[] = (expenseRes.data || []).map((e: any) => {
      const effectiveDate = e.status === 'paid' && e.payment_date ? e.payment_date : e.expense_date;
      const hasValidDate = /^\d{4}-\d{2}-\d{2}/.test(String(effectiveDate || ''));
      const derivedFY = hasValidDate
        ? getIndianFinancialYear(effectiveDate, fyStartMonth)
        : e.financial_year || getCurrentFinancialYear(fyStartMonth);
      return {
        ...e,
        financial_year: derivedFY,
        amount_requested: Number(e.amount_requested) || 0,
        amount_paid: e.amount_paid != null ? Number(e.amount_paid) : null,
        fund_name: fundMap.get(e.fund_id),
        expense_category_name: expCatMap.get(e.expense_category_id),
        project_name: e.project_id ? projMap.get(e.project_id) : undefined,
      };
    });

    const fundAllocations: FundAllocation[] = (allocRes.data || []).map((a: any) => ({
      ...a,
      allocated_amount: Number(a.allocated_amount) || 0,
      fund_name: fundMap.get(a.fund_id),
      project_name: a.project_id ? projMap.get(a.project_id) : undefined,
    }));

    const fundTransfers: FundTransfer[] = (transfersRes.data || []).map((t: any) => {
      const hasValidDate = /^\d{4}-\d{2}-\d{2}/.test(String(t.transfer_date || ''));
      return {
        ...t,
        financial_year: hasValidDate
          ? getIndianFinancialYear(t.transfer_date, fyStartMonth)
          : t.financial_year,
        amount: Number(t.amount) || 0,
        from_fund_name: fundMap.get(t.from_fund_id),
        to_fund_name: fundMap.get(t.to_fund_id),
      };
    });

    return {
      schemaReady: true,
      settings: settingsRes.data as FinanceSettings | null,
      chartOfAccounts: (coaRes.data || []) as ChartOfAccount[],
      fundSources: (sourcesRes.data || []) as FundSource[],
      funds,
      fundAllocations,
      fundTransfers,
      incomeCategories: (incCatRes.data || []) as FinanceCategory[],
      expenseCategories: (expCatRes.data || []) as FinanceCategory[],
      projects,
      donors,
      bankAccounts,
      budgets,
      incomeTransactions,
      expenseTransactions,
      attachments: (attachRes.data || []) as FinanceAttachment[],
      approvals,
      journalEntries,
      bankReconciliations,
      auditLogs,
      approvalLimits: (limitsRes.data || []) as FinanceApprovalLimit[],
      financeRoles,
    };
  },

  subscribeToRealtime(onChange: () => void) {
    if (!isSupabaseConfigured()) return () => {};
    const channel = supabase
      .channel(`phdy-finance-live-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'income_transactions' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expense_transactions' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'funds' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fund_transfers' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'journal_entries' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'budgets' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'finance_projects' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bank_reconciliations' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'finance_settings' }, onChange)
      .subscribe();

    return () => {
      try {
        supabase.removeChannel(channel);
      } catch {}
    };
  },

  async nextNumber(kind: 'income' | 'expense' | 'transfer' | 'journal', finYear: string): Promise<string> {
    const { data, error } = await supabase.rpc('finance_next_number', {
      p_kind: kind,
      p_fin_year: finYear,
    });
    if (error) throw error;
    return String(data);
  },

  async uploadPrivateAttachment(params: {
    file: File;
    entityType: FinanceAttachment['entity_type'];
    entityId: string;
    documentKind: FinanceAttachment['document_kind'];
    isPublished?: boolean;
    isConfidential?: boolean;
    userId?: string;
  }): Promise<FinanceAttachment> {
    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    let mime = params.file.type as FinanceAttachment['mime_type'];
    if (!allowed.includes(mime)) {
      const ext = params.file.name.split('.').pop()?.toLowerCase();
      if (ext === 'pdf') mime = 'application/pdf';
      else if (ext === 'png') mime = 'image/png';
      else if (ext === 'jpg' || ext === 'jpeg') mime = 'image/jpeg';
      else throw new Error('Only PDF, JPG, JPEG, and PNG documents are permitted.');
    }

    const cleanName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${params.entityType}/${params.entityId}/${Date.now()}_${cleanName}`;

    const { error: uploadErr } = await supabase.storage
      .from('finance-documents')
      .upload(storagePath, params.file, { contentType: mime, upsert: false });
    if (uploadErr) throw uploadErr;

    const { data, error: dbErr } = await supabase
      .from('finance_attachments')
      .insert([
        {
          entity_type: params.entityType,
          entity_id: params.entityId,
          document_kind: params.documentKind,
          file_name: params.file.name,
          mime_type: mime,
          file_size_bytes: params.file.size,
          storage_bucket: 'finance-documents',
          storage_path: storagePath,
          is_published: Boolean(params.isPublished),
          is_confidential: Boolean(params.isConfidential),
          uploaded_by: params.userId || null,
        },
      ])
      .select()
      .single();
    if (dbErr) throw dbErr;
    return data as FinanceAttachment;
  },

  async getSignedAttachmentUrl(att: FinanceAttachment): Promise<string> {
    if (att.external_url && /^https?:\/\//i.test(att.external_url)) {
      return att.external_url;
    }
    const { data, error } = await supabase.storage
      .from(att.storage_bucket || 'finance-documents')
      .createSignedUrl(att.storage_path, 300);
    if (error || !data?.signedUrl) {
      throw new Error(error?.message || 'Unable to generate secure signed link for document.');
    }
    return data.signedUrl;
  },

  async toggleAttachmentVisibility(id: string, patch: { is_published?: boolean; is_confidential?: boolean }) {
    const { error } = await supabase.from('finance_attachments').update(patch).eq('id', id);
    if (error) throw error;
  },

  async createIncomeEntry(params: {
    transaction_date: string;
    fund_id: string;
    income_category_id?: string | null;
    project_id?: string | null;
    member_id?: string | null;
    donor_type?: Donor['donor_type'];
    payer_display_name: string;
    donor_phone?: string;
    donor_email?: string;
    donor_org?: string;
    is_member_contribution: boolean;
    contribution_month?: string | null;
    amount: number;
    payment_mode: PaymentMode;
    payment_reference?: string;
    deposit_bank_account_id?: string | null;
    purpose: string;
    description?: string;
    is_published?: boolean;
    submitImmediately?: boolean;
    userId: string;
    attachmentFile?: File | null;
    fyStartMonth?: number;
  }): Promise<IncomeTransaction> {
    const cleanRef = normalizePaymentReference(params.payment_reference);

    // 1. Prefer atomic SECURITY DEFINER RPC (handles profile check, donor creation, receipt, approval queue & audit)
    const { data: rpcRow, error: rpcErr } = await supabase.rpc('finance_create_income_entry', {
      p_transaction_date: params.transaction_date,
      p_fund_id: params.fund_id,
      p_payer_display_name: params.payer_display_name.trim(),
      p_amount: params.amount,
      p_payment_mode: params.payment_mode,
      p_purpose: params.purpose.trim(),
      p_income_category_id: params.income_category_id || null,
      p_project_id: params.project_id || null,
      p_member_id: params.member_id || null,
      p_donor_type: params.donor_type || (params.is_member_contribution ? 'member' : 'individual'),
      p_donor_phone: params.donor_phone?.trim() || null,
      p_donor_email: params.donor_email?.trim() || null,
      p_donor_org: params.donor_org?.trim() || null,
      p_is_member_contribution: params.is_member_contribution,
      p_contribution_month: params.contribution_month || null,
      p_payment_reference: cleanRef || null,
      p_deposit_bank_account_id: params.deposit_bank_account_id || null,
      p_description: params.description?.trim() || null,
      p_is_published: Boolean(params.is_published),
      p_submit_immediately: params.submitImmediately !== false,
    });

    if (!rpcErr && rpcRow) {
      const created = rpcRow as IncomeTransaction;
      if (params.attachmentFile) {
        await this.uploadPrivateAttachment({
          file: params.attachmentFile,
          entityType: 'income',
          entityId: created.id,
          documentKind: 'receipt',
          isPublished: Boolean(params.is_published),
          isConfidential: false,
          userId: params.userId,
        });
      }
      return created;
    }

    if (rpcErr && !isMissingRpcError(rpcErr)) {
      const rawMsg = String(rpcErr?.message || '');
      if (
        cleanRef &&
        (rawMsg.toLowerCase().includes('duplicate payment reference') ||
          String(rpcErr?.code || '') === '23505')
      ) {
        const { data: dup } = await supabase
          .from('income_transactions')
          .select('receipt_number, payer_display_name, amount, transaction_date')
          .ilike('payment_reference', cleanRef)
          .not('approval_status', 'in', '("rejected","cancelled")')
          .limit(1)
          .maybeSingle();
        if (dup) {
          throw new Error(
            `Duplicate payment reference detected (already recorded on Receipt ${dup.receipt_number} for ${dup.payer_display_name}, ₹${Number(dup.amount).toLocaleString('en-IN')} on ${dup.transaction_date}). Leave UTR blank for Cash/no UTR or add a unique suffix.`
          );
        }
      }
      throw new Error(formatFinanceError(rpcErr, 'Failed to save income record.'));
    }

    // 2. Direct table fallback if RPC isn't deployed yet
    if (cleanRef) {
      const { data: dup } = await supabase
        .from('income_transactions')
        .select('id, receipt_number, payer_display_name, amount, transaction_date')
        .ilike('payment_reference', cleanRef)
        .not('approval_status', 'in', '("rejected","cancelled")')
        .limit(1)
        .maybeSingle();
      if (dup) {
        throw new Error(
          `Duplicate payment reference detected (already recorded on Receipt ${dup.receipt_number} for ${dup.payer_display_name}, ₹${Number(dup.amount).toLocaleString('en-IN')} on ${dup.transaction_date}). Leave UTR blank for Cash/no UTR or add a unique suffix.`
        );
      }
    }

    const finYear = getIndianFinancialYear(params.transaction_date, params.fyStartMonth || 4);
    const receiptNo = await this.nextNumber('income', finYear);

    // Create / reuse donor record when appropriate
    let donorId: string | null = null;
    if (!params.is_member_contribution || params.donor_phone || params.donor_email) {
      const { data: dData, error: donorErr } = await supabase
        .from('donors')
        .insert([
          {
            donor_type: params.donor_type || (params.is_member_contribution ? 'member' : 'individual'),
            full_name: params.payer_display_name.trim(),
            organization_name: params.donor_org?.trim() || null,
            phone: params.donor_phone?.trim() || null,
            email: params.donor_email?.trim() || null,
            member_id: params.member_id || null,
            is_confidential: true,
            created_by: params.userId,
          },
        ])
        .select('id')
        .single();
      if (donorErr) {
        throw new Error(formatFinanceError(donorErr, 'Unable to register donor record.'));
      }
      donorId = dData?.id || null;
    }

    const status = params.submitImmediately === false ? 'draft' : 'submitted';
    const { data, error } = await supabase
      .from('income_transactions')
      .insert([
        {
          receipt_number: receiptNo,
          transaction_date: params.transaction_date,
          financial_year: finYear,
          fund_id: params.fund_id,
          income_category_id: params.income_category_id || null,
          project_id: params.project_id || null,
          donor_id: donorId,
          member_id: params.member_id || null,
          payer_display_name: params.payer_display_name.trim(),
          contribution_month: params.contribution_month || null,
          is_member_contribution: params.is_member_contribution,
          amount: params.amount,
          payment_mode: params.payment_mode,
          payment_reference: cleanRef || null,
          deposit_bank_account_id: params.deposit_bank_account_id || null,
          purpose: params.purpose.trim(),
          description: params.description?.trim() || null,
          received_by: params.userId,
          approval_status: status,
          is_published: Boolean(params.is_published),
          created_by: params.userId,
        },
      ])
      .select()
      .single();
    if (error) {
      throw new Error(formatFinanceError(error, 'Failed to save income record.'));
    }

    const { error: appErr } = await supabase.from('finance_approvals').insert([
      {
        entity_type: 'income',
        entity_id: data.id,
        approval_stage: 1,
        action: 'submitted',
        actor_id: params.userId,
        remarks: `Income entry ${receiptNo} logged`,
      },
    ]);
    if (appErr) {
      console.warn('[finance_approvals insert notice]:', appErr.message);
    }

    if (params.attachmentFile) {
      await this.uploadPrivateAttachment({
        file: params.attachmentFile,
        entityType: 'income',
        entityId: data.id,
        documentKind: 'receipt',
        isPublished: Boolean(params.is_published),
        isConfidential: false,
        userId: params.userId,
      });
    }

    return data as IncomeTransaction;
  },

  async processIncomeApproval(incomeId: string, action: 'approved' | 'rejected' | 'returned', remarks?: string) {
    const { data, error } = await supabase.rpc('finance_process_income_approval', {
      p_income_id: incomeId,
      p_action: action,
      p_remarks: remarks || null,
    });
    if (error) throw new Error(formatFinanceError(error, 'Income approval failed.'));
    return data;
  },

  async createExpenseRequest(params: {
    expense_date: string;
    project_id?: string | null;
    fund_id: string;
    expense_category_id: string;
    resolution_id?: string | null;
    vendor_name: string;
    purpose: string;
    description?: string;
    amount_requested: number;
    payment_mode?: PaymentMode | null;
    bill_number?: string;
    is_published?: boolean;
    submitNow: boolean;
    userId: string;
    billFile?: File | null;
    extraFiles?: File[];
    fyStartMonth?: number;
  }): Promise<ExpenseTransaction> {
    // 1. Prefer atomic SECURITY DEFINER RPC
    const { data: rpcRow, error: rpcErr } = await supabase.rpc('finance_create_expense_request', {
      p_expense_date: params.expense_date,
      p_fund_id: params.fund_id,
      p_expense_category_id: params.expense_category_id,
      p_vendor_name: params.vendor_name.trim(),
      p_purpose: params.purpose.trim(),
      p_amount_requested: params.amount_requested,
      p_project_id: params.project_id || null,
      p_resolution_id: params.resolution_id || null,
      p_description: params.description?.trim() || null,
      p_payment_mode: params.payment_mode || 'UPI',
      p_bill_number: params.bill_number?.trim() || null,
      p_is_published: Boolean(params.is_published),
      p_submit_now: params.submitNow,
    });

    if (!rpcErr && rpcRow) {
      const created = rpcRow as ExpenseTransaction;
      if (params.billFile) {
        await this.uploadPrivateAttachment({
          file: params.billFile,
          entityType: 'expense',
          entityId: created.id,
          documentKind: 'bill',
          isPublished: Boolean(params.is_published),
          isConfidential: false,
          userId: params.userId,
        });
      }
      if (params.extraFiles && params.extraFiles.length > 0) {
        for (const f of params.extraFiles) {
          await this.uploadPrivateAttachment({
            file: f,
            entityType: 'expense',
            entityId: created.id,
            documentKind: 'photo',
            isPublished: Boolean(params.is_published),
            isConfidential: false,
            userId: params.userId,
          });
        }
      }
      return created;
    }

    if (rpcErr && !isMissingRpcError(rpcErr)) {
      throw new Error(formatFinanceError(rpcErr, 'Failed to save expenditure request.'));
    }

    // 2. Fallback direct insert
    const finYear = getIndianFinancialYear(params.expense_date, params.fyStartMonth || 4);
    const expNo = await this.nextNumber('expense', finYear);

    const { data, error } = await supabase
      .from('expense_transactions')
      .insert([
        {
          expense_number: expNo,
          project_id: params.project_id || null,
          fund_id: params.fund_id,
          expense_category_id: params.expense_category_id,
          resolution_id: params.resolution_id || null,
          requested_by: params.userId,
          vendor_name: params.vendor_name.trim(),
          purpose: params.purpose.trim(),
          description: params.description?.trim() || null,
          amount_requested: params.amount_requested,
          expense_date: params.expense_date,
          financial_year: finYear,
          payment_mode: params.payment_mode || 'UPI',
          bill_number: params.bill_number?.trim() || null,
          status: params.submitNow ? 'submitted' : 'draft',
          is_published: Boolean(params.is_published),
        },
      ])
      .select()
      .single();
    if (error) throw new Error(formatFinanceError(error, 'Failed to save expenditure request.'));

    if (params.submitNow) {
      const { error: appErr } = await supabase.from('finance_approvals').insert([
        {
          entity_type: 'expense',
          entity_id: data.id,
          approval_stage: 1,
          action: 'submitted',
          actor_id: params.userId,
          remarks: `Submitted expenditure request ${expNo}`,
        },
      ]);
      if (appErr) {
        console.warn('[finance_approvals insert notice]:', appErr.message);
      }
    }

    if (params.billFile) {
      await this.uploadPrivateAttachment({
        file: params.billFile,
        entityType: 'expense',
        entityId: data.id,
        documentKind: 'bill',
        isPublished: Boolean(params.is_published),
        isConfidential: false,
        userId: params.userId,
      });
    }

    if (params.extraFiles && params.extraFiles.length > 0) {
      for (const f of params.extraFiles) {
        await this.uploadPrivateAttachment({
          file: f,
          entityType: 'expense',
          entityId: data.id,
          documentKind: 'photo',
          isPublished: Boolean(params.is_published),
          isConfidential: false,
          userId: params.userId,
        });
      }
    }

    return data as ExpenseTransaction;
  },

  async processExpenseWorkflow(params: {
    expenseId: string;
    action: 'submitted' | 'under_review' | 'approved' | 'rejected' | 'returned' | 'cancelled' | 'paid';
    remarks?: string;
    payment_mode?: PaymentMode;
    payment_reference?: string;
    bank_account_id?: string | null;
    payment_date?: string;
    amount_paid?: number;
  }) {
    const { data, error } = await supabase.rpc('finance_process_expense_workflow', {
      p_expense_id: params.expenseId,
      p_action: params.action,
      p_remarks: params.remarks || null,
      p_payment_mode: params.payment_mode || null,
      p_payment_reference: params.payment_reference || null,
      p_bank_account_id: params.bank_account_id || null,
      p_payment_date: params.payment_date || null,
      p_amount_paid: params.amount_paid ?? null,
    });
    if (error) throw new Error(formatFinanceError(error, 'Expenditure workflow action failed.'));
    return data;
  },

  async createFund(params: {
    name: string;
    fund_type: string;
    description: string;
    source_id?: string | null;
    allocated_amount: number;
    is_restricted: boolean;
    purpose: string;
    userId: string;
  }) {
    const fundCode = `FND-${Math.floor(100 + Math.random() * 899)}`;
    const { data, error } = await supabase
      .from('funds')
      .insert([
        {
          fund_code: fundCode,
          name: params.name.trim(),
          fund_type: params.fund_type.trim(),
          description: params.description.trim(),
          source_id: params.source_id || null,
          allocated_amount: params.allocated_amount,
          is_restricted: params.is_restricted,
          purpose: params.purpose.trim(),
          is_custom: true,
          created_by: params.userId,
        },
      ])
      .select()
      .single();
    if (error) throw new Error(formatFinanceError(error, 'Failed to create fund.'));
    return data;
  },

  async createFundAllocation(params: {
    fund_id: string;
    project_id?: string | null;
    budget_id?: string | null;
    financial_year: string;
    allocated_amount: number;
    purpose: string;
    userId: string;
  }) {
    const { data, error } = await supabase
      .from('fund_allocations')
      .insert([
        {
          fund_id: params.fund_id,
          project_id: params.project_id || null,
          budget_id: params.budget_id || null,
          financial_year: params.financial_year,
          allocated_amount: params.allocated_amount,
          purpose: params.purpose.trim(),
          approved_by: params.userId,
        },
      ])
      .select()
      .single();
    if (error) throw new Error(formatFinanceError(error, 'Failed to record fund allocation.'));
    return data;
  },

  async createFundTransfer(params: {
    from_fund_id: string;
    to_fund_id: string;
    amount: number;
    transfer_date: string;
    reason: string;
    userId: string;
    fyStartMonth?: number;
  }) {
    const finYear = getIndianFinancialYear(params.transfer_date, params.fyStartMonth || 4);
    const trfNo = await this.nextNumber('transfer', finYear);
    const { data, error } = await supabase
      .from('fund_transfers')
      .insert([
        {
          transfer_number: trfNo,
          from_fund_id: params.from_fund_id,
          to_fund_id: params.to_fund_id,
          amount: params.amount,
          transfer_date: params.transfer_date,
          financial_year: finYear,
          reason: params.reason.trim(),
          status: 'submitted',
          requested_by: params.userId,
        },
      ])
      .select()
      .single();
    if (error) throw new Error(formatFinanceError(error, 'Failed to submit fund transfer.'));
    return data;
  },

  async processFundTransfer(transferId: string, action: 'approved' | 'rejected', remarks?: string) {
    const { data, error } = await supabase.rpc('finance_process_fund_transfer', {
      p_transfer_id: transferId,
      p_action: action,
      p_remarks: remarks || null,
    });
    if (error) throw new Error(formatFinanceError(error, 'Failed to process fund transfer.'));
    return data;
  },

  async createBudget(params: {
    title: string;
    financial_year: string;
    fund_id?: string | null;
    project_id?: string | null;
    notes?: string;
    userId: string;
    items: Array<{ expense_category_id: string; line_title: string; planned_amount: number; notes?: string }>;
  }) {
    const total = params.items.reduce((s, i) => s + (Number(i.planned_amount) || 0), 0);
    const code = `BDG-${params.financial_year}-${Math.floor(100 + Math.random() * 899)}`;
    const { data: b, error: bErr } = await supabase
      .from('budgets')
      .insert([
        {
          budget_code: code,
          title: params.title.trim(),
          financial_year: params.financial_year,
          fund_id: params.fund_id || null,
          project_id: params.project_id || null,
          total_amount: total,
          status: 'approved',
          notes: params.notes?.trim() || null,
          created_by: params.userId,
          approved_by: params.userId,
          approved_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();
    if (bErr) throw new Error(formatFinanceError(bErr, 'Failed to create budget.'));

    if (params.items.length > 0) {
      const { error: iErr } = await supabase.from('budget_items').insert(
        params.items.map((item) => ({
          budget_id: b.id,
          expense_category_id: item.expense_category_id || null,
          line_title: item.line_title.trim(),
          planned_amount: Number(item.planned_amount) || 0,
          notes: item.notes || null,
        }))
      );
      if (iErr) throw new Error(formatFinanceError(iErr, 'Failed to save budget line items.'));
    }
    return b;
  },

  async createProject(params: {
    name: string;
    description: string;
    objectives: string;
    approved_budget: number;
    funding_fund_id?: string | null;
    start_date?: string;
    expected_completion_date?: string;
    status: FinanceProject['status'];
    userId: string;
  }) {
    const code = `PRJ-${Math.floor(100 + Math.random() * 899)}`;
    const { data, error } = await supabase
      .from('finance_projects')
      .insert([
        {
          project_code: code,
          name: params.name.trim(),
          description: params.description.trim(),
          objectives: params.objectives.trim(),
          approved_budget: params.approved_budget,
          funding_fund_id: params.funding_fund_id || null,
          start_date: params.start_date || null,
          expected_completion_date: params.expected_completion_date || null,
          status: params.status,
          created_by: params.userId,
        },
      ])
      .select()
      .single();
    if (error) throw new Error(formatFinanceError(error, 'Failed to create project.'));
    return data;
  },

  async updateProjectStatus(projectId: string, status: FinanceProject['status'], completionReportUrl?: string) {
    const patch: Record<string, any> = { status, updated_at: new Date().toISOString() };
    if (status === 'completed') patch.actual_completion_date = new Date().toISOString().slice(0, 10);
    if (completionReportUrl !== undefined) patch.completion_report_url = completionReportUrl;
    const { error } = await supabase.from('finance_projects').update(patch).eq('id', projectId);
    if (error) throw new Error(formatFinanceError(error, 'Failed to update project status.'));
  },

  async reverseJournalEntry(entryId: string, reason: string) {
    const { data, error } = await supabase.rpc('finance_reverse_journal_entry', {
      p_entry_id: entryId,
      p_reason: reason,
    });
    if (error) throw new Error(formatFinanceError(error, 'Failed to reverse journal entry.'));
    return data;
  },

  async postManualJournal(params: {
    source_type: 'opening_balance' | 'adjustment';
    entry_date: string;
    financial_year: string;
    description: string;
    debit_account_id: string;
    credit_account_id: string;
    amount: number;
    fund_id?: string | null;
    project_id?: string | null;
  }) {
    const { data, error } = await supabase.rpc('finance_post_manual_journal', {
      p_source_type: params.source_type,
      p_entry_date: params.entry_date,
      p_financial_year: params.financial_year,
      p_description: params.description,
      p_debit_account_id: params.debit_account_id,
      p_credit_account_id: params.credit_account_id,
      p_amount: params.amount,
      p_fund_id: params.fund_id || null,
      p_project_id: params.project_id || null,
    });
    if (error) throw new Error(formatFinanceError(error, 'Failed to post journal entry.'));
    return data;
  },

  async closeFinancialYear(financialYear: string) {
    const { data, error } = await supabase.rpc('finance_close_financial_year', {
      p_financial_year: financialYear,
    });
    if (error) throw new Error(formatFinanceError(error, 'Failed to close financial year.'));
    return data;
  },

  async importBankStatementRows(params: {
    bank_account_id: string;
    rows: Array<{
      statement_date: string;
      bank_reference: string;
      narration: string;
      statement_type: 'credit' | 'debit';
      amount: number;
    }>;
    incomeTransactions: IncomeTransaction[];
    expenseTransactions: ExpenseTransaction[];
    userId: string;
  }) {
    const batchId = crypto.randomUUID();
    const toInsert = params.rows.map((r) => {
      let matchedType: 'income' | 'expense' | null = null;
      let matchedId: string | null = null;
      let status: 'matched' | 'unmatched' = 'unmatched';

      if (r.statement_type === 'credit') {
        const match = params.incomeTransactions.find(
          (i) =>
            i.approval_status === 'posted' &&
            Math.abs(i.amount - r.amount) < 0.01 &&
            ((r.bank_reference &&
              i.payment_reference &&
              i.payment_reference.toLowerCase().trim() === r.bank_reference.toLowerCase().trim()) ||
              i.transaction_date === r.statement_date)
        );
        if (match) {
          matchedType = 'income';
          matchedId = match.id;
          status = 'matched';
        }
      } else {
        const match = params.expenseTransactions.find(
          (e) =>
            e.status === 'paid' &&
            Math.abs((e.amount_paid ?? e.amount_requested) - r.amount) < 0.01 &&
            ((r.bank_reference &&
              e.payment_reference &&
              e.payment_reference.toLowerCase().trim() === r.bank_reference.toLowerCase().trim()) ||
              (e.payment_date || e.expense_date) === r.statement_date)
        );
        if (match) {
          matchedType = 'expense';
          matchedId = match.id;
          status = 'matched';
        }
      }

      return {
        bank_account_id: params.bank_account_id,
        statement_batch_id: batchId,
        statement_date: r.statement_date,
        bank_reference: r.bank_reference || null,
        narration: r.narration,
        statement_type: r.statement_type,
        amount: r.amount,
        matched_entity_type: matchedType,
        matched_entity_id: matchedId,
        reconciliation_status: status,
        reconciled_by: status === 'matched' ? params.userId : null,
        reconciled_at: status === 'matched' ? new Date().toISOString() : null,
      };
    });

    const { error } = await supabase.from('bank_reconciliations').insert(toInsert);
    if (error) throw new Error(formatFinanceError(error, 'Failed to import bank statement rows.'));
    return toInsert.length;
  },

  async updateBankReconciliation(params: {
    id: string;
    reconciliation_status: 'matched' | 'unmatched' | 'manually_reviewed';
    matched_entity_type?: 'income' | 'expense' | 'fund_transfer' | null;
    matched_entity_id?: string | null;
    review_notes?: string;
    userId: string;
  }) {
    const { error } = await supabase
      .from('bank_reconciliations')
      .update({
        reconciliation_status: params.reconciliation_status,
        matched_entity_type: params.matched_entity_type ?? null,
        matched_entity_id: params.matched_entity_id ?? null,
        review_notes: params.review_notes || null,
        reconciled_by: params.userId,
        reconciled_at: new Date().toISOString(),
      })
      .eq('id', params.id);
    if (error) throw new Error(formatFinanceError(error, 'Failed to update reconciliation row.'));
  },

  async updateSettings(id: string, patch: Partial<FinanceSettings>, userId: string) {
    const { error } = await supabase
      .from('finance_settings')
      .update({ ...patch, updated_by: userId, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(formatFinanceError(error, 'Failed to update finance settings.'));
  },

  async addCategory(kind: 'income' | 'expense', name: string) {
    const prefix = kind === 'income' ? 'INC' : 'EXP';
    const code = `${prefix}-${name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .slice(0, 14)}-${Math.floor(10 + Math.random() * 89)}`;
    const table = kind === 'income' ? 'income_categories' : 'expense_categories';
    const { error } = await supabase.from(table).insert([{ name: name.trim(), code, is_system: false }]);
    if (error) throw new Error(formatFinanceError(error, 'Failed to add category.'));
  },

  async assignFinanceRole(targetUserId: string, role: FinanceRole, assignedBy: string) {
    const { error } = await supabase
      .from('finance_user_roles')
      .upsert(
        {
          user_id: targetUserId,
          role,
          is_active: true,
          assigned_by: assignedBy,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
    if (error) throw new Error(formatFinanceError(error, 'Failed to assign finance role.'));
  },

  async togglePublishedTransaction(kind: 'income' | 'expense', id: string, isPublished: boolean) {
    const { error: rpcErr } = await supabase.rpc('finance_toggle_publish', {
      p_kind: kind,
      p_id: id,
      p_published: isPublished,
    });
    if (!rpcErr) return;

    if (!isMissingRpcError(rpcErr)) {
      throw new Error(formatFinanceError(rpcErr, 'Unable to update visibility.'));
    }

    const table = kind === 'income' ? 'income_transactions' : 'expense_transactions';
    const { error } = await supabase.from(table).update({ is_published: isPublished }).eq('id', id);
    if (error) throw new Error(formatFinanceError(error, 'Unable to update visibility.'));
  },
};
