export type FinanceRole = 'finance_admin' | 'financial_officer' | 'member_viewer';

export type FinanceSectionId =
  | 'dashboard'
  | 'funds'
  | 'income'
  | 'contributions'
  | 'expenditure'
  | 'budgets'
  | 'approvals'
  | 'ledger'
  | 'projects'
  | 'documents'
  | 'reconciliation'
  | 'reports'
  | 'audit'
  | 'settings';

export type PaymentMode = 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque' | 'Other';

export type IncomeApprovalStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'posted'
  | 'rejected'
  | 'returned'
  | 'cancelled';

export type ExpenseStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'paid'
  | 'rejected'
  | 'returned'
  | 'cancelled';

export type FundTransferStatus = 'draft' | 'submitted' | 'approved' | 'posted' | 'rejected' | 'cancelled';

export interface FinanceUserRoleRecord {
  id: string;
  user_id: string;
  role: FinanceRole;
  is_active: boolean;
  assigned_by?: string | null;
  assigned_at?: string;
  full_name?: string;
  email?: string;
}

export interface FinanceSettings {
  id: string;
  organization_name: string;
  financial_year_start_month: number;
  active_financial_year: string;
  closed_financial_years: string[];
  receipt_prefix: string;
  expense_prefix: string;
  contribution_policy: 'voluntary' | 'fixed_optional_waiver' | 'mandatory';
  default_monthly_contribution: number;
  contribution_frequency: 'monthly' | 'quarterly' | 'annual' | 'one_time';
  second_approver_threshold: number;
  enable_dual_approver: boolean;
  updated_at?: string;
}

export interface FinanceApprovalLimit {
  id: string;
  entity_type: 'income' | 'expense' | 'fund_transfer' | 'budget';
  min_amount: number;
  max_amount?: number | null;
  requires_second_approver: boolean;
  approver_role: 'finance_admin' | 'financial_officer';
  second_approver_role?: 'finance_admin' | 'financial_officer' | null;
  is_active: boolean;
}

export interface ChartOfAccount {
  id: string;
  account_code: string;
  account_name: string;
  account_type: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  sub_type?: string | null;
  is_cash_or_bank: boolean;
  is_system: boolean;
  is_active: boolean;
}

export interface FundSource {
  id: string;
  name: string;
  source_type: 'internal' | 'individual' | 'csr' | 'government' | 'campaign' | 'event' | 'other';
  description?: string;
  is_active: boolean;
}

export interface FundSummary {
  id: string;
  fund_code: string;
  name: string;
  fund_type: string;
  description?: string;
  source_id?: string | null;
  funding_source_name?: string;
  allocated_amount: number;
  received_amount: number;
  utilized_amount: number;
  transfers_in: number;
  transfers_out: number;
  available_balance: number;
  is_restricted: boolean;
  purpose: string;
  status: 'active' | 'frozen' | 'closed';
  created_at?: string;
}

export interface FundAllocation {
  id: string;
  fund_id: string;
  fund_name?: string;
  project_id?: string | null;
  project_name?: string;
  budget_id?: string | null;
  financial_year: string;
  allocated_amount: number;
  purpose: string;
  status: 'active' | 'cancelled' | 'closed';
  allocated_at?: string;
}

export interface FundTransfer {
  id: string;
  transfer_number: string;
  from_fund_id: string;
  from_fund_name?: string;
  to_fund_id: string;
  to_fund_name?: string;
  amount: number;
  transfer_date: string;
  financial_year: string;
  reason: string;
  status: FundTransferStatus;
  requested_by?: string | null;
  approved_by?: string | null;
  rejection_reason?: string | null;
  journal_entry_id?: string | null;
  created_at?: string;
}

export interface FinanceCategory {
  id: string;
  name: string;
  code: string;
  linked_account_id?: string | null;
  is_system: boolean;
  is_active: boolean;
}

export interface Donor {
  id: string;
  donor_type: 'member' | 'individual' | 'csr' | 'government' | 'organization';
  full_name: string;
  organization_name?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  pan_masked?: string | null;
  is_confidential: boolean;
  member_id?: string | null;
  created_at?: string;
}

export interface IncomeTransaction {
  id: string;
  receipt_number: string;
  transaction_date: string;
  financial_year: string;
  fund_id: string;
  fund_name?: string;
  income_category_id?: string | null;
  income_category_name?: string;
  project_id?: string | null;
  project_name?: string;
  donor_id?: string | null;
  member_id?: string | null;
  payer_display_name: string;
  contribution_month?: string | null;
  is_member_contribution: boolean;
  amount: number;
  payment_mode: PaymentMode;
  payment_reference?: string | null;
  deposit_bank_account_id?: string | null;
  purpose: string;
  description?: string | null;
  received_by?: string | null;
  received_by_name?: string;
  approval_status: IncomeApprovalStatus;
  rejection_reason?: string | null;
  is_published: boolean;
  journal_entry_id?: string | null;
  legacy_tx_id?: string | null;
  created_by?: string | null;
  created_at?: string;
}

export interface ExpenseTransaction {
  id: string;
  expense_number: string;
  project_id?: string | null;
  project_name?: string;
  fund_id: string;
  fund_name?: string;
  expense_category_id: string;
  expense_category_name?: string;
  resolution_id?: string | null;
  requested_by?: string | null;
  requested_by_name?: string;
  vendor_name: string;
  purpose: string;
  description?: string | null;
  amount_requested: number;
  amount_paid?: number | null;
  expense_date: string;
  payment_date?: string | null;
  financial_year: string;
  payment_mode?: PaymentMode | null;
  payment_reference?: string | null;
  bank_account_id?: string | null;
  bill_number?: string | null;
  status: ExpenseStatus;
  rejection_reason?: string | null;
  is_published: boolean;
  journal_entry_id?: string | null;
  legacy_tx_id?: string | null;
  created_at?: string;
}

export interface FinanceAttachment {
  id: string;
  entity_type: 'income' | 'expense' | 'fund_transfer' | 'project' | 'bank_reconciliation';
  entity_id: string;
  document_kind: 'bill' | 'receipt' | 'payment_proof' | 'photo' | 'resolution' | 'statement' | 'completion_report' | 'other';
  file_name: string;
  mime_type: 'application/pdf' | 'image/jpeg' | 'image/png';
  file_size_bytes?: number;
  storage_bucket: string;
  storage_path: string;
  external_url?: string | null;
  is_published: boolean;
  is_confidential: boolean;
  uploaded_by?: string | null;
  created_at?: string;
}

export interface FinanceApprovalRecord {
  id: string;
  entity_type: 'income' | 'expense' | 'fund_transfer' | 'budget' | 'reversal';
  entity_id: string;
  approval_stage: 1 | 2;
  action: 'submitted' | 'reviewed' | 'approved' | 'rejected' | 'returned' | 'paid' | 'cancelled' | 'reversed';
  actor_id?: string | null;
  actor_name?: string;
  remarks?: string | null;
  created_at: string;
}

export interface JournalLine {
  id: string;
  journal_entry_id: string;
  line_order: number;
  account_id: string;
  account_code?: string;
  account_name?: string;
  account_type?: string;
  fund_id?: string | null;
  fund_name?: string;
  project_id?: string | null;
  line_memo?: string | null;
  debit_amount: number;
  credit_amount: number;
}

export interface JournalEntry {
  id: string;
  entry_number: string;
  entry_date: string;
  financial_year: string;
  source_type: 'opening_balance' | 'income' | 'expense' | 'fund_transfer' | 'adjustment' | 'reversal' | 'year_close';
  source_id?: string | null;
  description: string;
  status: 'posted' | 'reversed';
  reversed_entry_id?: string | null;
  reversal_reason?: string | null;
  posted_by?: string | null;
  posted_at: string;
  lines?: JournalLine[];
}

export interface FinanceProject {
  id: string;
  project_code: string;
  legacy_work_id?: number | null;
  name: string;
  description?: string | null;
  objectives?: string | null;
  approved_budget: number;
  funding_fund_id?: string | null;
  funding_fund_name?: string;
  start_date?: string | null;
  expected_completion_date?: string | null;
  actual_completion_date?: string | null;
  status: 'planned' | 'active' | 'on_hold' | 'completed' | 'cancelled';
  completion_report_url?: string | null;
  is_published: boolean;
  total_expenditure: number;
  remaining_budget: number;
}

export interface Budget {
  id: string;
  budget_code: string;
  title: string;
  financial_year: string;
  fund_id?: string | null;
  fund_name?: string;
  project_id?: string | null;
  project_name?: string;
  total_amount: number;
  status: 'draft' | 'submitted' | 'approved' | 'active' | 'closed';
  notes?: string | null;
  created_at?: string;
  items?: BudgetItem[];
}

export interface BudgetItem {
  id: string;
  budget_id: string;
  expense_category_id?: string | null;
  expense_category_name?: string;
  line_title: string;
  planned_amount: number;
  notes?: string | null;
}

export interface BankAccount {
  id: string;
  account_label: string;
  bank_name: string;
  account_number_masked: string;
  ifsc_code?: string | null;
  branch_name?: string | null;
  account_type: 'savings' | 'current' | 'petty_cash';
  linked_gl_account_id: string;
  opening_balance: number;
  is_confidential: boolean;
  is_active: boolean;
}

export interface BankReconciliationRow {
  id: string;
  bank_account_id: string;
  statement_batch_id: string;
  statement_date: string;
  bank_reference?: string | null;
  narration?: string | null;
  statement_type: 'credit' | 'debit';
  amount: number;
  matched_entity_type?: 'income' | 'expense' | 'fund_transfer' | null;
  matched_entity_id?: string | null;
  reconciliation_status: 'matched' | 'unmatched' | 'manually_reviewed';
  review_notes?: string | null;
  reconciled_at?: string | null;
  created_at?: string;
}

export interface FinanceAuditLog {
  id: string;
  actor_id?: string | null;
  actor_email?: string | null;
  actor_role?: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  previous_values?: Record<string, any> | null;
  new_values?: Record<string, any> | null;
  reason?: string | null;
  created_at: string;
}

export interface FinanceFilters {
  financialYear: string;
  month: string;
  fundId: string;
  projectId: string;
  incomeCategoryId: string;
  expenseCategoryId: string;
}
