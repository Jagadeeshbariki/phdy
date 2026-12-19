-- ==============================================================================
-- PHDY PORTAL: ACCOUNTS & FINANCIAL TRANSPARENCY MODULE
-- Safe, Additive, Idempotent PostgreSQL / Supabase Migration
-- Preserves all existing tables: auth.users, profiles, members,
-- membership_requests, phdy_resolutions, phdy_fund_transactions,
-- village_panchayat_accounting.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ==============================================================================
-- MIGRATION 001: GOVERNANCE, ROLES, SETTINGS & MASTER TABLES
-- ==============================================================================

-- 1. finance_permissions
CREATE TABLE IF NOT EXISTS public.finance_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    module TEXT NOT NULL,
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. finance_user_roles
CREATE TABLE IF NOT EXISTS public.finance_user_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('finance_admin', 'financial_officer', 'member_viewer')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_finance_user_roles_user ON public.finance_user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_finance_user_roles_role ON public.finance_user_roles(role);

-- 3. finance_approval_limits
CREATE TABLE IF NOT EXISTS public.finance_approval_limits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type TEXT NOT NULL CHECK (entity_type IN ('income', 'expense', 'fund_transfer', 'budget')),
    min_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (min_amount >= 0),
    max_amount NUMERIC(14, 2),
    requires_second_approver BOOLEAN NOT NULL DEFAULT false,
    approver_role TEXT NOT NULL DEFAULT 'finance_admin' CHECK (approver_role IN ('finance_admin', 'financial_officer')),
    second_approver_role TEXT CHECK (second_approver_role IS NULL OR second_approver_role IN ('finance_admin', 'financial_officer')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. finance_settings (single-row or multi-FY global configuration)
CREATE TABLE IF NOT EXISTS public.finance_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_name TEXT NOT NULL DEFAULT 'Pedda Harivanam Development Youth (PHDY)',
    financial_year_start_month SMALLINT NOT NULL DEFAULT 4 CHECK (financial_year_start_month BETWEEN 1 AND 12),
    active_financial_year TEXT NOT NULL DEFAULT '2026-27',
    closed_financial_years TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    receipt_prefix TEXT NOT NULL DEFAULT 'PHDY/INC',
    expense_prefix TEXT NOT NULL DEFAULT 'PHDY/EXP',
    contribution_policy TEXT NOT NULL DEFAULT 'voluntary' CHECK (contribution_policy IN ('voluntary', 'fixed_optional_waiver', 'mandatory')),
    default_monthly_contribution NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (default_monthly_contribution >= 0),
    contribution_frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (contribution_frequency IN ('monthly', 'quarterly', 'annual', 'one_time')),
    second_approver_threshold NUMERIC(14, 2) NOT NULL DEFAULT 10000 CHECK (second_approver_threshold >= 0),
    enable_dual_approver BOOLEAN NOT NULL DEFAULT true,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. chart_of_accounts
CREATE TABLE IF NOT EXISTS public.chart_of_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_code TEXT NOT NULL UNIQUE,
    account_name TEXT NOT NULL,
    account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'income', 'expense')),
    sub_type TEXT,
    parent_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
    is_cash_or_bank BOOLEAN NOT NULL DEFAULT false,
    is_system BOOLEAN NOT NULL DEFAULT true,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_coa_type ON public.chart_of_accounts(account_type);

-- 6. fund_sources
CREATE TABLE IF NOT EXISTS public.fund_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    source_type TEXT NOT NULL CHECK (source_type IN ('internal', 'individual', 'csr', 'government', 'campaign', 'event', 'other')),
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. funds
CREATE TABLE IF NOT EXISTS public.funds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    fund_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL UNIQUE,
    fund_type TEXT NOT NULL,
    description TEXT,
    source_id UUID REFERENCES public.fund_sources(id) ON DELETE SET NULL,
    allocated_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (allocated_amount >= 0),
    is_restricted BOOLEAN NOT NULL DEFAULT false,
    purpose TEXT NOT NULL,
    linked_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen', 'closed')),
    is_custom BOOLEAN NOT NULL DEFAULT false,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_funds_status ON public.funds(status);

-- 8. income_categories
CREATE TABLE IF NOT EXISTS public.income_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL UNIQUE,
    linked_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
    is_system BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. expense_categories
CREATE TABLE IF NOT EXISTS public.expense_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL UNIQUE,
    linked_account_id UUID REFERENCES public.chart_of_accounts(id) ON DELETE SET NULL,
    is_system BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. finance_projects (Integrates PHDY development projects / WORKS_DATA)
CREATE TABLE IF NOT EXISTS public.finance_projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_code TEXT NOT NULL UNIQUE,
    legacy_work_id INTEGER UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    objectives TEXT,
    approved_budget NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (approved_budget >= 0),
    funding_fund_id UUID REFERENCES public.funds(id) ON DELETE SET NULL,
    start_date DATE,
    expected_completion_date DATE,
    actual_completion_date DATE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('planned', 'active', 'on_hold', 'completed', 'cancelled')),
    completion_report_url TEXT,
    is_published BOOLEAN NOT NULL DEFAULT true,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- MIGRATION 002: TRANSACTIONAL, LEDGER, BUDGET, BANK & AUDIT TABLES
-- ==============================================================================

-- 11. donors
CREATE TABLE IF NOT EXISTS public.donors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    donor_type TEXT NOT NULL DEFAULT 'individual' CHECK (donor_type IN ('member', 'individual', 'csr', 'government', 'organization')),
    full_name TEXT NOT NULL,
    organization_name TEXT,
    phone TEXT,
    email TEXT,
    address TEXT,
    pan_masked TEXT,
    is_confidential BOOLEAN NOT NULL DEFAULT true,
    member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_donors_member ON public.donors(member_id);

-- 12. bank_accounts
CREATE TABLE IF NOT EXISTS public.bank_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_label TEXT NOT NULL UNIQUE,
    bank_name TEXT NOT NULL,
    account_number_masked TEXT NOT NULL,
    ifsc_code TEXT,
    branch_name TEXT,
    account_type TEXT NOT NULL CHECK (account_type IN ('savings', 'current', 'petty_cash')),
    linked_gl_account_id UUID NOT NULL REFERENCES public.chart_of_accounts(id) ON DELETE RESTRICT,
    opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
    is_confidential BOOLEAN NOT NULL DEFAULT true,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. budgets
CREATE TABLE IF NOT EXISTS public.budgets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    budget_code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    financial_year TEXT NOT NULL,
    fund_id UUID REFERENCES public.funds(id) ON DELETE SET NULL,
    project_id UUID REFERENCES public.finance_projects(id) ON DELETE SET NULL,
    total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'active', 'closed')),
    notes TEXT,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_budgets_fy ON public.budgets(financial_year);

-- 14. budget_items
CREATE TABLE IF NOT EXISTS public.budget_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    budget_id UUID NOT NULL REFERENCES public.budgets(id) ON DELETE CASCADE,
    expense_category_id UUID REFERENCES public.expense_categories(id) ON DELETE SET NULL,
    line_title TEXT NOT NULL,
    planned_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (planned_amount >= 0),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_budget_items_budget ON public.budget_items(budget_id);

-- 15. fund_allocations
CREATE TABLE IF NOT EXISTS public.fund_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    fund_id UUID NOT NULL REFERENCES public.funds(id) ON DELETE RESTRICT,
    project_id UUID REFERENCES public.finance_projects(id) ON DELETE SET NULL,
    budget_id UUID REFERENCES public.budgets(id) ON DELETE SET NULL,
    financial_year TEXT NOT NULL,
    allocated_amount NUMERIC(14, 2) NOT NULL CHECK (allocated_amount > 0),
    purpose TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'closed')),
    approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    allocated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_fund_allocations_fund ON public.fund_allocations(fund_id);

-- 16. journal_entries
CREATE TABLE IF NOT EXISTS public.journal_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_number TEXT NOT NULL UNIQUE,
    entry_date DATE NOT NULL,
    financial_year TEXT NOT NULL,
    source_type TEXT NOT NULL CHECK (source_type IN ('opening_balance', 'income', 'expense', 'fund_transfer', 'adjustment', 'reversal', 'year_close')),
    source_id UUID,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
    reversed_entry_id UUID REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
    reversal_reason TEXT,
    posted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_journal_entries_fy ON public.journal_entries(financial_year);
CREATE INDEX IF NOT EXISTS idx_journal_entries_source ON public.journal_entries(source_type, source_id);

-- 17. journal_lines
CREATE TABLE IF NOT EXISTS public.journal_lines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_entry_id UUID NOT NULL REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
    line_order SMALLINT NOT NULL DEFAULT 1,
    account_id UUID NOT NULL REFERENCES public.chart_of_accounts(id) ON DELETE RESTRICT,
    fund_id UUID REFERENCES public.funds(id) ON DELETE RESTRICT,
    project_id UUID REFERENCES public.finance_projects(id) ON DELETE SET NULL,
    line_memo TEXT,
    debit_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (debit_amount >= 0),
    credit_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_journal_line_side CHECK (
        (debit_amount > 0 AND credit_amount = 0) OR
        (credit_amount > 0 AND debit_amount = 0)
    )
);
CREATE INDEX IF NOT EXISTS idx_journal_lines_entry ON public.journal_lines(journal_entry_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON public.journal_lines(account_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_fund ON public.journal_lines(fund_id);

-- 18. fund_transfers
CREATE TABLE IF NOT EXISTS public.fund_transfers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transfer_number TEXT NOT NULL UNIQUE,
    from_fund_id UUID NOT NULL REFERENCES public.funds(id) ON DELETE RESTRICT,
    to_fund_id UUID NOT NULL REFERENCES public.funds(id) ON DELETE RESTRICT,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    transfer_date DATE NOT NULL DEFAULT CURRENT_DATE,
    financial_year TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft', 'submitted', 'approved', 'posted', 'rejected', 'cancelled')),
    requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    rejection_reason TEXT,
    journal_entry_id UUID REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_distinct_transfer_funds CHECK (from_fund_id <> to_fund_id)
);

-- 19. income_transactions
CREATE TABLE IF NOT EXISTS public.income_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_number TEXT NOT NULL UNIQUE,
    transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
    financial_year TEXT NOT NULL,
    fund_id UUID NOT NULL REFERENCES public.funds(id) ON DELETE RESTRICT,
    income_category_id UUID REFERENCES public.income_categories(id) ON DELETE SET NULL,
    project_id UUID REFERENCES public.finance_projects(id) ON DELETE SET NULL,
    donor_id UUID REFERENCES public.donors(id) ON DELETE SET NULL,
    member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
    payer_display_name TEXT NOT NULL,
    contribution_month TEXT,
    is_member_contribution BOOLEAN NOT NULL DEFAULT false,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount >= 0),
    payment_mode TEXT NOT NULL CHECK (payment_mode IN ('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other')),
    payment_reference TEXT,
    deposit_bank_account_id UUID REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
    purpose TEXT NOT NULL,
    description TEXT,
    received_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    approval_status TEXT NOT NULL DEFAULT 'submitted' CHECK (
        approval_status IN ('draft', 'submitted', 'under_review', 'approved', 'posted', 'rejected', 'returned', 'cancelled')
    ),
    rejection_reason TEXT,
    is_published BOOLEAN NOT NULL DEFAULT false,
    journal_entry_id UUID REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
    legacy_tx_id TEXT UNIQUE,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_income_fy ON public.income_transactions(financial_year);
CREATE INDEX IF NOT EXISTS idx_income_fund ON public.income_transactions(fund_id);
CREATE INDEX IF NOT EXISTS idx_income_member ON public.income_transactions(member_id);
CREATE INDEX IF NOT EXISTS idx_income_status ON public.income_transactions(approval_status);
-- Duplicate UTR / bank reference guard across active/posted income transactions
CREATE UNIQUE INDEX IF NOT EXISTS uq_income_payment_reference
ON public.income_transactions (LOWER(TRIM(payment_reference)))
WHERE payment_reference IS NOT NULL
  AND TRIM(payment_reference) <> ''
  AND approval_status NOT IN ('rejected', 'cancelled');

-- 20. income_receipts
CREATE TABLE IF NOT EXISTS public.income_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    income_transaction_id UUID NOT NULL UNIQUE REFERENCES public.income_transactions(id) ON DELETE CASCADE,
    receipt_number TEXT NOT NULL UNIQUE,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    issued_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    pdf_storage_path TEXT,
    checksum TEXT
);

-- 21. expense_transactions
CREATE TABLE IF NOT EXISTS public.expense_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_number TEXT NOT NULL UNIQUE,
    project_id UUID REFERENCES public.finance_projects(id) ON DELETE SET NULL,
    fund_id UUID NOT NULL REFERENCES public.funds(id) ON DELETE RESTRICT,
    expense_category_id UUID NOT NULL REFERENCES public.expense_categories(id) ON DELETE RESTRICT,
    resolution_id TEXT,
    requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    vendor_name TEXT NOT NULL,
    purpose TEXT NOT NULL,
    description TEXT,
    amount_requested NUMERIC(14, 2) NOT NULL CHECK (amount_requested > 0),
    amount_paid NUMERIC(14, 2) CHECK (amount_paid IS NULL OR amount_paid >= 0),
    expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
    payment_date DATE,
    financial_year TEXT NOT NULL,
    payment_mode TEXT CHECK (payment_mode IS NULL OR payment_mode IN ('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other')),
    payment_reference TEXT,
    bank_account_id UUID REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
    bill_number TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (
        status IN ('draft', 'submitted', 'under_review', 'approved', 'paid', 'rejected', 'returned', 'cancelled')
    ),
    rejection_reason TEXT,
    is_published BOOLEAN NOT NULL DEFAULT false,
    journal_entry_id UUID REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
    legacy_tx_id TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_expense_fy ON public.expense_transactions(financial_year);
CREATE INDEX IF NOT EXISTS idx_expense_fund ON public.expense_transactions(fund_id);
CREATE INDEX IF NOT EXISTS idx_expense_project ON public.expense_transactions(project_id);
CREATE INDEX IF NOT EXISTS idx_expense_status ON public.expense_transactions(status);

-- 22. finance_attachments
CREATE TABLE IF NOT EXISTS public.finance_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type TEXT NOT NULL CHECK (entity_type IN ('income', 'expense', 'fund_transfer', 'project', 'bank_reconciliation')),
    entity_id UUID NOT NULL,
    document_kind TEXT NOT NULL DEFAULT 'bill' CHECK (document_kind IN ('bill', 'receipt', 'payment_proof', 'photo', 'resolution', 'statement', 'completion_report', 'other')),
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
    file_size_bytes BIGINT,
    storage_bucket TEXT NOT NULL DEFAULT 'finance-documents',
    storage_path TEXT NOT NULL,
    external_url TEXT,
    is_published BOOLEAN NOT NULL DEFAULT false,
    is_confidential BOOLEAN NOT NULL DEFAULT false,
    uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_finance_attachments_entity ON public.finance_attachments(entity_type, entity_id);

-- 23. finance_approvals
CREATE TABLE IF NOT EXISTS public.finance_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type TEXT NOT NULL CHECK (entity_type IN ('income', 'expense', 'fund_transfer', 'budget', 'reversal')),
    entity_id UUID NOT NULL,
    approval_stage SMALLINT NOT NULL DEFAULT 1 CHECK (approval_stage IN (1, 2)),
    action TEXT NOT NULL CHECK (action IN ('submitted', 'reviewed', 'approved', 'rejected', 'returned', 'paid', 'cancelled', 'reversed')),
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    remarks TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_finance_approvals_entity ON public.finance_approvals(entity_type, entity_id);

-- 24. bank_reconciliations
CREATE TABLE IF NOT EXISTS public.bank_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bank_account_id UUID NOT NULL REFERENCES public.bank_accounts(id) ON DELETE RESTRICT,
    statement_batch_id UUID NOT NULL DEFAULT gen_random_uuid(),
    statement_date DATE NOT NULL,
    bank_reference TEXT,
    narration TEXT,
    statement_type TEXT NOT NULL CHECK (statement_type IN ('credit', 'debit')),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    matched_entity_type TEXT CHECK (matched_entity_type IS NULL OR matched_entity_type IN ('income', 'expense', 'fund_transfer')),
    matched_entity_id UUID,
    reconciliation_status TEXT NOT NULL DEFAULT 'unmatched' CHECK (reconciliation_status IN ('matched', 'unmatched', 'manually_reviewed')),
    review_notes TEXT,
    reconciled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reconciled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bank_recon_account ON public.bank_reconciliations(bank_account_id);
CREATE INDEX IF NOT EXISTS idx_bank_recon_status ON public.bank_reconciliations(reconciliation_status);

-- 25. finance_audit_logs (Append-only)
CREATE TABLE IF NOT EXISTS public.finance_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_email TEXT,
    actor_role TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    previous_values JSONB,
    new_values JSONB,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_finance_audit_entity ON public.finance_audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_finance_audit_created ON public.finance_audit_logs(created_at DESC);

-- ==============================================================================
-- MIGRATION 003: SEQUENCES, IMMUTABILITY TRIGGERS, VIEWS & ATOMIC RPCs
-- ==============================================================================

CREATE SEQUENCE IF NOT EXISTS public.phdy_inc_receipt_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.phdy_exp_voucher_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.phdy_je_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.phdy_transfer_seq START WITH 1 INCREMENT BY 1;

-- Role & Profile helper functions
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN false;
    END IF;

    IF LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org') THEN
        RETURN true;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE id = auth.uid()
          AND is_admin = true
          AND status = 'active'
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_ensure_caller_profile()
RETURNS UUID
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT;
    v_name TEXT;
    v_is_designated BOOLEAN := false;
BEGIN
    IF v_uid IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT
        COALESCE(email, COALESCE(auth.jwt() ->> 'email', '')),
        COALESCE(
            NULLIF(BTRIM(raw_user_meta_data ->> 'full_name'), ''),
            NULLIF(BTRIM(raw_user_meta_data ->> 'name'), ''),
            NULLIF(split_part(COALESCE(email, COALESCE(auth.jwt() ->> 'email', '')), '@', 1), ''),
            'PHDY Member'
        )
    INTO v_email, v_name
    FROM auth.users
    WHERE id = v_uid;

    v_email := COALESCE(v_email, COALESCE(auth.jwt() ->> 'email', ''));
    v_name := COALESCE(NULLIF(BTRIM(v_name), ''), NULLIF(split_part(v_email, '@', 1), ''), 'PHDY Member');
    v_is_designated := LOWER(v_email) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org');

    INSERT INTO public.profiles (id, full_name, email, is_admin, status)
    VALUES (v_uid, v_name, v_email, v_is_designated, 'active')
    ON CONFLICT (id) DO UPDATE
    SET
        is_admin = CASE WHEN v_is_designated THEN true ELSE public.profiles.is_admin END,
        status = CASE WHEN v_is_designated THEN 'active' ELSE public.profiles.status END,
        updated_at = NOW();

    IF v_is_designated THEN
        INSERT INTO public.finance_user_roles (user_id, role, is_active)
        VALUES (v_uid, 'finance_admin', true)
        ON CONFLICT (user_id) DO UPDATE
        SET role = 'finance_admin', is_active = true, updated_at = NOW();
    END IF;

    RETURN v_uid;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_finance_role()
RETURNS TEXT
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT := LOWER(COALESCE(auth.jwt() ->> 'email', ''));
    v_role TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RETURN NULL;
    END IF;

    IF v_email IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org') THEN
        RETURN 'finance_admin';
    END IF;

    IF public.is_admin() THEN
        RETURN 'finance_admin';
    END IF;

    SELECT role INTO v_role
    FROM public.finance_user_roles
    WHERE user_id = v_uid AND is_active = true
    LIMIT 1;

    IF v_role IS NOT NULL THEN
        RETURN v_role;
    END IF;

    IF to_regclass('public.user_roles') IS NOT NULL AND to_regclass('public.roles') IS NOT NULL THEN
        EXECUTE '
            SELECT r.name
            FROM public.user_roles ur
            JOIN public.roles r ON r.id = ur.role_id
            WHERE ur.user_id = $1 AND LOWER(r.name) IN (''admin'', ''super_admin'')
            LIMIT 1
        ' INTO v_role USING v_uid;
        IF v_role IS NOT NULL THEN
            RETURN 'finance_admin';
        END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM public.members WHERE user_id = v_uid AND status = 'active')
       OR EXISTS (SELECT 1 FROM public.membership_requests WHERE user_id = v_uid AND LOWER(COALESCE(status, '')) = 'approved') THEN
        RETURN 'member_viewer';
    END IF;

    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_finance_admin()
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE sql
STABLE
AS $$
    SELECT COALESCE(public.get_my_finance_role() = 'finance_admin', false);
$$;

CREATE OR REPLACE FUNCTION public.is_finance_officer_or_admin()
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE sql
STABLE
AS $$
    SELECT COALESCE(public.get_my_finance_role() IN ('finance_admin', 'financial_officer'), false);
$$;

CREATE OR REPLACE FUNCTION public.is_phdy_member_or_above()
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE sql
STABLE
AS $$
    SELECT COALESCE(public.get_my_finance_role() IN ('finance_admin', 'financial_officer', 'member_viewer'), false);
$$;

-- Append-only audit trigger
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Audit history is append-only and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_finance_audit_immutable ON public.finance_audit_logs;
CREATE TRIGGER trg_finance_audit_immutable
BEFORE UPDATE OR DELETE ON public.finance_audit_logs
FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Posted journal entry & line immutability triggers
CREATE OR REPLACE FUNCTION public.prevent_journal_entry_mutation()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Posted journal entries cannot be deleted. Record a reversal entry instead.';
    END IF;
    IF COALESCE(current_setting('phdy.finance_rpc', true), '') = '1' THEN
        RETURN NEW;
    END IF;
    IF OLD.status = 'posted' AND NEW.status = 'reversed'
       AND NEW.entry_number = OLD.entry_number
       AND NEW.entry_date = OLD.entry_date
       AND NEW.financial_year = OLD.financial_year
       AND NEW.description = OLD.description THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Posted journal entries cannot be modified directly. Create a reversal entry instead.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_journal_entries_immutable ON public.journal_entries;
CREATE TRIGGER trg_journal_entries_immutable
BEFORE UPDATE OR DELETE ON public.journal_entries
FOR EACH ROW EXECUTE FUNCTION public.prevent_journal_entry_mutation();

CREATE OR REPLACE FUNCTION public.prevent_journal_line_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Posted journal lines cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_journal_lines_immutable ON public.journal_lines;
CREATE TRIGGER trg_journal_lines_immutable
BEFORE UPDATE OR DELETE ON public.journal_lines
FOR EACH ROW EXECUTE FUNCTION public.prevent_journal_line_mutation();

-- Deferrable constraint trigger enforcing Total Debits = Total Credits on every journal entry
CREATE OR REPLACE FUNCTION public.verify_journal_entry_balanced()
RETURNS TRIGGER AS $$
DECLARE
    v_entry_id UUID;
    v_debits NUMERIC(14, 2);
    v_credits NUMERIC(14, 2);
    v_line_count INTEGER;
BEGIN
    v_entry_id := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
    SELECT
        COALESCE(SUM(debit_amount), 0),
        COALESCE(SUM(credit_amount), 0),
        COUNT(*)
    INTO v_debits, v_credits, v_line_count
    FROM public.journal_lines
    WHERE journal_entry_id = v_entry_id;

    IF v_line_count < 2 THEN
        RAISE EXCEPTION 'Double-entry validation failed: journal entry % must have at least 2 lines.', v_entry_id;
    END IF;
    IF v_debits <= 0 OR v_debits <> v_credits THEN
        RAISE EXCEPTION 'Double-entry validation failed for entry %: debits (%) must equal credits (%).', v_entry_id, v_debits, v_credits;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_verify_journal_balanced ON public.journal_lines;
CREATE CONSTRAINT TRIGGER trg_verify_journal_balanced
AFTER INSERT OR UPDATE OR DELETE ON public.journal_lines
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.verify_journal_entry_balanced();

-- Guard approved/posted income & paid/approved expense transactions from deletion or direct tampering
CREATE OR REPLACE FUNCTION public.protect_posted_income()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.approval_status IN ('approved', 'posted') THEN
            RAISE EXCEPTION 'Approved or posted income transactions cannot be deleted.';
        END IF;
        RETURN OLD;
    END IF;
    IF OLD.approval_status = 'posted' AND COALESCE(current_setting('phdy.finance_rpc', true), '') <> '1' THEN
        IF NEW.amount <> OLD.amount
           OR NEW.fund_id <> OLD.fund_id
           OR NEW.transaction_date <> OLD.transaction_date
           OR NEW.receipt_number <> OLD.receipt_number
           OR NEW.financial_year <> OLD.financial_year THEN
            RAISE EXCEPTION 'Posted income transactions cannot have amount, fund, receipt, or date altered directly. Use a reversal entry.';
        END IF;
        IF NEW.approval_status <> 'posted' THEN
            RAISE EXCEPTION 'Posted income status cannot be changed directly. Use an authorized reversal entry.';
        END IF;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_protect_posted_income ON public.income_transactions;
CREATE TRIGGER trg_protect_posted_income
BEFORE UPDATE OR DELETE ON public.income_transactions
FOR EACH ROW EXECUTE FUNCTION public.protect_posted_income();

CREATE OR REPLACE FUNCTION public.protect_posted_expense()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status IN ('approved', 'paid') THEN
            RAISE EXCEPTION 'Approved or paid expenditure transactions cannot be deleted.';
        END IF;
        RETURN OLD;
    END IF;
    IF OLD.status = 'paid' AND COALESCE(current_setting('phdy.finance_rpc', true), '') <> '1' THEN
        IF COALESCE(NEW.amount_paid, 0) <> COALESCE(OLD.amount_paid, 0)
           OR NEW.fund_id <> OLD.fund_id
           OR NEW.amount_requested <> OLD.amount_requested
           OR NEW.expense_number <> OLD.expense_number
           OR NEW.financial_year <> OLD.financial_year THEN
            RAISE EXCEPTION 'Paid expenditure transactions cannot be modified directly. Record a reversal entry instead.';
        END IF;
        IF NEW.status <> 'paid' THEN
            RAISE EXCEPTION 'Paid expenditure status cannot be changed directly. Use an authorized reversal entry.';
        END IF;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_protect_posted_expense ON public.expense_transactions;
CREATE TRIGGER trg_protect_posted_expense
BEFORE UPDATE OR DELETE ON public.expense_transactions
FOR EACH ROW EXECUTE FUNCTION public.protect_posted_expense();

-- Dynamic Fund Balance Function & View (no editable balance truth column)
CREATE OR REPLACE FUNCTION public.finance_get_fund_balance(p_fund_id UUID)
RETURNS NUMERIC(14, 2)
SECURITY DEFINER
SET search_path = public
LANGUAGE sql
STABLE
AS $$
    SELECT
        COALESCE((
            SELECT SUM(amount)
            FROM public.income_transactions
            WHERE fund_id = p_fund_id AND approval_status = 'posted'
        ), 0)
        + COALESCE((
            SELECT SUM(amount)
            FROM public.fund_transfers
            WHERE to_fund_id = p_fund_id AND status = 'posted'
        ), 0)
        - COALESCE((
            SELECT SUM(COALESCE(amount_paid, amount_requested))
            FROM public.expense_transactions
            WHERE fund_id = p_fund_id AND status = 'paid'
        ), 0)
        - COALESCE((
            SELECT SUM(amount)
            FROM public.fund_transfers
            WHERE from_fund_id = p_fund_id AND status = 'posted'
        ), 0);
$$;

CREATE OR REPLACE VIEW public.v_fund_balances AS
SELECT
    f.id,
    f.fund_code,
    f.name,
    f.fund_type,
    f.description,
    fs.name AS funding_source_name,
    f.allocated_amount,
    COALESCE((
        SELECT SUM(i.amount)
        FROM public.income_transactions i
        WHERE i.fund_id = f.id AND i.approval_status = 'posted'
    ), 0)::NUMERIC(14,2) AS received_amount,
    COALESCE((
        SELECT SUM(COALESCE(e.amount_paid, e.amount_requested))
        FROM public.expense_transactions e
        WHERE e.fund_id = f.id AND e.status = 'paid'
    ), 0)::NUMERIC(14,2) AS utilized_amount,
    COALESCE((
        SELECT SUM(ft_in.amount)
        FROM public.fund_transfers ft_in
        WHERE ft_in.to_fund_id = f.id AND ft_in.status = 'posted'
    ), 0)::NUMERIC(14,2) AS transfers_in,
    COALESCE((
        SELECT SUM(ft_out.amount)
        FROM public.fund_transfers ft_out
        WHERE ft_out.from_fund_id = f.id AND ft_out.status = 'posted'
    ), 0)::NUMERIC(14,2) AS transfers_out,
    public.finance_get_fund_balance(f.id) AS available_balance,
    f.is_restricted,
    f.purpose,
    f.status,
    f.created_at
FROM public.funds f
LEFT JOIN public.fund_sources fs ON fs.id = f.source_id;

CREATE OR REPLACE VIEW public.v_project_financials AS
SELECT
    p.id,
    p.project_code,
    p.legacy_work_id,
    p.name,
    p.description,
    p.objectives,
    p.approved_budget,
    p.funding_fund_id,
    f.name AS funding_fund_name,
    p.start_date,
    p.expected_completion_date,
    p.actual_completion_date,
    p.status,
    p.completion_report_url,
    p.is_published,
    COALESCE((
        SELECT SUM(COALESCE(e.amount_paid, e.amount_requested))
        FROM public.expense_transactions e
        WHERE e.project_id = p.id AND e.status = 'paid'
    ), 0)::NUMERIC(14,2) AS total_expenditure,
    (p.approved_budget - COALESCE((
        SELECT SUM(COALESCE(e.amount_paid, e.amount_requested))
        FROM public.expense_transactions e
        WHERE e.project_id = p.id AND e.status = 'paid'
    ), 0))::NUMERIC(14,2) AS remaining_budget,
    p.created_at
FROM public.finance_projects p
LEFT JOIN public.funds f ON f.id = p.funding_fund_id;

-- Compute Financial Year strictly from a date and configured start month (default April = 4)
CREATE OR REPLACE FUNCTION public.finance_fy_for_date(
    p_date DATE,
    p_start_month INTEGER DEFAULT NULL
)
RETURNS TEXT
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_date DATE := COALESCE(p_date, CURRENT_DATE);
    v_start_month INTEGER;
    v_yr INTEGER;
    v_mo INTEGER;
BEGIN
    IF p_start_month IS NOT NULL THEN
        v_start_month := LEAST(12, GREATEST(1, p_start_month));
    ELSE
        SELECT COALESCE(financial_year_start_month, 4) INTO v_start_month
        FROM public.finance_settings
        LIMIT 1;
        v_start_month := LEAST(12, GREATEST(1, COALESCE(v_start_month, 4)));
    END IF;

    v_yr := EXTRACT(YEAR FROM v_date)::INTEGER;
    v_mo := EXTRACT(MONTH FROM v_date)::INTEGER;

    IF v_start_month = 1 THEN
        RETURN v_yr::TEXT;
    ELSIF v_mo >= v_start_month THEN
        RETURN v_yr::TEXT || '-' || RIGHT((v_yr + 1)::TEXT, 2);
    ELSE
        RETURN (v_yr - 1)::TEXT || '-' || RIGHT(v_yr::TEXT, 2);
    END IF;
END;
$$;

-- Sequence number generator helper
CREATE OR REPLACE FUNCTION public.finance_next_number(p_kind TEXT, p_fin_year TEXT DEFAULT NULL)
RETURNS TEXT
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
DECLARE
    v_yr TEXT := COALESCE(NULLIF(TRIM(p_fin_year), ''), public.finance_fy_for_date(CURRENT_DATE));
    v_inc_prefix TEXT := 'PHDY/INC';
    v_exp_prefix TEXT := 'PHDY/EXP';
    v_num BIGINT;
BEGIN
    SELECT
        COALESCE(NULLIF(TRIM(receipt_prefix), ''), 'PHDY/INC'),
        COALESCE(NULLIF(TRIM(expense_prefix), ''), 'PHDY/EXP')
    INTO v_inc_prefix, v_exp_prefix
    FROM public.finance_settings
    LIMIT 1;

    IF p_kind = 'income' THEN
        v_num := nextval('public.phdy_inc_receipt_seq');
        RETURN v_inc_prefix || '/' || v_yr || '/' || LPAD(v_num::TEXT, 3, '0');
    ELSIF p_kind = 'expense' THEN
        v_num := nextval('public.phdy_exp_voucher_seq');
        RETURN v_exp_prefix || '/' || v_yr || '/' || LPAD(v_num::TEXT, 3, '0');
    ELSIF p_kind = 'transfer' THEN
        v_num := nextval('public.phdy_transfer_seq');
        RETURN 'PHDY/TRF/' || v_yr || '/' || LPAD(v_num::TEXT, 3, '0');
    ELSE
        v_num := nextval('public.phdy_je_seq');
        RETURN 'JE/' || v_yr || '/' || LPAD(v_num::TEXT, 4, '0');
    END IF;
END;
$$;

-- Helper: Append audit row
CREATE OR REPLACE FUNCTION public.finance_write_audit(
    p_action TEXT,
    p_entity_type TEXT,
    p_entity_id TEXT,
    p_prev JSONB DEFAULT NULL,
    p_new JSONB DEFAULT NULL,
    p_reason TEXT DEFAULT NULL
)
RETURNS VOID
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT := COALESCE(auth.jwt() ->> 'email', '');
    v_role TEXT := public.get_my_finance_role();
BEGIN
    INSERT INTO public.finance_audit_logs (
        actor_id, actor_email, actor_role, action, entity_type, entity_id,
        previous_values, new_values, reason
    ) VALUES (
        v_uid, NULLIF(v_email, ''), v_role, p_action, p_entity_type, p_entity_id,
        p_prev, p_new, p_reason
    );
END;
$$;

-- Atomic RPC 1: Approve / Reject / Return Income Transaction & Post Double-Entry Journal
CREATE OR REPLACE FUNCTION public.finance_process_income_approval(
    p_income_id UUID,
    p_action TEXT,
    p_remarks TEXT DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_tx RECORD;
    v_je_id UUID;
    v_je_no TEXT;
    v_debit_acct_id UUID;
    v_credit_acct_id UUID;
    v_cash_acct_id UUID;
    v_bank_acct_id UUID;
    v_stage1_exists BOOLEAN;
    v_threshold NUMERIC(14,2) := 10000;
    v_dual_enabled BOOLEAN := true;
BEGIN
    IF v_uid IS NULL OR NOT public.is_finance_admin() THEN
        RAISE EXCEPTION 'Only Finance Administrators can approve or reject income records.';
    END IF;

    SELECT * INTO v_tx FROM public.income_transactions WHERE id = p_income_id FOR UPDATE;
    IF v_tx IS NULL THEN
        RAISE EXCEPTION 'Income record not found.';
    END IF;

    IF v_tx.created_by = v_uid THEN
        RAISE EXCEPTION 'Self-approval is prohibited: you cannot approve or reject an entry you created.';
    END IF;

    IF v_tx.approval_status IN ('posted', 'rejected', 'cancelled') THEN
        RAISE EXCEPTION 'Transaction is already finalized (status: %).', v_tx.approval_status;
    END IF;

    IF p_action IN ('rejected', 'returned') THEN
        IF NULLIF(TRIM(COALESCE(p_remarks, '')), '') IS NULL THEN
            RAISE EXCEPTION 'A reason/remark is mandatory when rejecting or returning an entry.';
        END IF;
        UPDATE public.income_transactions
        SET approval_status = p_action, rejection_reason = p_remarks
        WHERE id = p_income_id;

        INSERT INTO public.finance_approvals (entity_type, entity_id, approval_stage, action, actor_id, remarks)
        VALUES ('income', p_income_id, 1, p_action, v_uid, p_remarks);

        PERFORM public.finance_write_audit(
            'income_' || p_action, 'income_transactions', p_income_id::TEXT,
            jsonb_build_object('approval_status', v_tx.approval_status),
            jsonb_build_object('approval_status', p_action, 'rejection_reason', p_remarks),
            p_remarks
        );
        RETURN jsonb_build_object('success', true, 'status', p_action);
    END IF;

    IF p_action <> 'approved' THEN
        RAISE EXCEPTION 'Unsupported action: %', p_action;
    END IF;

    SELECT second_approver_threshold, enable_dual_approver
    INTO v_threshold, v_dual_enabled
    FROM public.finance_settings
    LIMIT 1;

    -- Optional 2nd committee approval gate for high-value income if enabled
    IF COALESCE(v_dual_enabled, false) AND v_tx.amount >= COALESCE(v_threshold, 10000) THEN
        SELECT EXISTS (
            SELECT 1 FROM public.finance_approvals
            WHERE entity_type = 'income' AND entity_id = p_income_id AND action = 'approved' AND approval_stage = 1
        ) INTO v_stage1_exists;

        IF NOT v_stage1_exists THEN
            INSERT INTO public.finance_approvals (entity_type, entity_id, approval_stage, action, actor_id, remarks)
            VALUES ('income', p_income_id, 1, 'approved', v_uid, COALESCE(p_remarks, 'Stage 1 approved'));

            UPDATE public.income_transactions
            SET approval_status = 'under_review'
            WHERE id = p_income_id;

            PERFORM public.finance_write_audit(
                'income_stage1_approved', 'income_transactions', p_income_id::TEXT,
                jsonb_build_object('approval_status', v_tx.approval_status),
                jsonb_build_object('approval_status', 'under_review'),
                p_remarks
            );
            RETURN jsonb_build_object('success', true, 'status', 'under_review', 'stage', 1, 'awaiting_second_approver', true);
        ELSE
            IF EXISTS (
                SELECT 1 FROM public.finance_approvals
                WHERE entity_type = 'income' AND entity_id = p_income_id AND action = 'approved' AND approval_stage = 1 AND actor_id = v_uid
            ) THEN
                RAISE EXCEPTION 'A different Finance Admin must provide the second approval for transactions >= %.', v_threshold;
            END IF;
        END IF;
    END IF;

    -- Determine Cash / Bank GL Account & Income GL Account
    SELECT id INTO v_cash_acct_id FROM public.chart_of_accounts WHERE account_code = '1000' LIMIT 1;
    SELECT id INTO v_bank_acct_id FROM public.chart_of_accounts WHERE account_code = '1010' LIMIT 1;

    IF v_tx.deposit_bank_account_id IS NOT NULL THEN
        SELECT linked_gl_account_id INTO v_debit_acct_id FROM public.bank_accounts WHERE id = v_tx.deposit_bank_account_id;
    END IF;
    IF v_debit_acct_id IS NULL THEN
        v_debit_acct_id := CASE WHEN v_tx.payment_mode = 'Cash' THEN v_cash_acct_id ELSE v_bank_acct_id END;
    END IF;

    SELECT linked_account_id INTO v_credit_acct_id FROM public.income_categories WHERE id = v_tx.income_category_id;
    IF v_credit_acct_id IS NULL THEN
        SELECT id INTO v_credit_acct_id FROM public.chart_of_accounts WHERE account_code = '4000' LIMIT 1;
    END IF;

    -- Post Journal Entry if amount > 0
    IF v_tx.amount > 0 THEN
        v_je_no := public.finance_next_number('journal', v_tx.financial_year);
        INSERT INTO public.journal_entries (
            entry_number, entry_date, financial_year, source_type, source_id, description, status, posted_by
        ) VALUES (
            v_je_no, v_tx.transaction_date, v_tx.financial_year, 'income', p_income_id,
            'Income Receipt ' || v_tx.receipt_number || ' - ' || v_tx.payer_display_name || ' (' || v_tx.purpose || ')',
            'posted', v_uid
        )
        RETURNING id INTO v_je_id;

        INSERT INTO public.journal_lines (journal_entry_id, line_order, account_id, fund_id, project_id, line_memo, debit_amount, credit_amount)
        VALUES
            (v_je_id, 1, v_debit_acct_id, v_tx.fund_id, v_tx.project_id, 'Receipt via ' || v_tx.payment_mode, v_tx.amount, 0),
            (v_je_id, 2, v_credit_acct_id, v_tx.fund_id, v_tx.project_id, v_tx.purpose, 0, v_tx.amount);
    END IF;

    INSERT INTO public.income_receipts (income_transaction_id, receipt_number, issued_by)
    VALUES (p_income_id, v_tx.receipt_number, v_uid)
    ON CONFLICT (income_transaction_id) DO NOTHING;

    UPDATE public.income_transactions
    SET approval_status = 'posted', journal_entry_id = v_je_id
    WHERE id = p_income_id;

    INSERT INTO public.finance_approvals (entity_type, entity_id, approval_stage, action, actor_id, remarks)
    VALUES ('income', p_income_id, CASE WHEN v_stage1_exists THEN 2 ELSE 1 END, 'approved', v_uid, p_remarks);

    PERFORM public.finance_write_audit(
        'income_posted', 'income_transactions', p_income_id::TEXT,
        jsonb_build_object('approval_status', v_tx.approval_status),
        jsonb_build_object('approval_status', 'posted', 'journal_entry_id', v_je_id),
        p_remarks
    );

    RETURN jsonb_build_object('success', true, 'status', 'posted', 'journal_entry_id', v_je_id);
END;
$$;

-- Atomic RPC 2: Expenditure Workflow (submit -> under_review -> approve -> pay, plus reject/return/cancel)
CREATE OR REPLACE FUNCTION public.finance_process_expense_workflow(
    p_expense_id UUID,
    p_action TEXT,
    p_remarks TEXT DEFAULT NULL,
    p_payment_mode TEXT DEFAULT NULL,
    p_payment_reference TEXT DEFAULT NULL,
    p_bank_account_id UUID DEFAULT NULL,
    p_payment_date DATE DEFAULT NULL,
    p_amount_paid NUMERIC DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_exp RECORD;
    v_avail NUMERIC(14,2);
    v_je_id UUID;
    v_je_no TEXT;
    v_exp_acct_id UUID;
    v_pay_acct_id UUID;
    v_cash_acct_id UUID;
    v_bank_acct_id UUID;
    v_final_paid NUMERIC(14,2);
    v_final_mode TEXT;
    v_stage1_exists BOOLEAN := false;
    v_threshold NUMERIC(14,2) := 10000;
    v_dual_enabled BOOLEAN := true;
BEGIN
    IF v_uid IS NULL OR NOT public.is_finance_officer_or_admin() THEN
        RAISE EXCEPTION 'Unauthorized: Finance role required.';
    END IF;

    SELECT * INTO v_exp FROM public.expense_transactions WHERE id = p_expense_id FOR UPDATE;
    IF v_exp IS NULL THEN
        RAISE EXCEPTION 'Expenditure record not found.';
    END IF;

    IF p_action = 'submitted' THEN
        IF v_exp.status NOT IN ('draft', 'returned') THEN
            RAISE EXCEPTION 'Only Draft or Returned expenses can be submitted.';
        END IF;
        UPDATE public.expense_transactions SET status = 'submitted' WHERE id = p_expense_id;
        INSERT INTO public.finance_approvals (entity_type, entity_id, action, actor_id, remarks)
        VALUES ('expense', p_expense_id, 'submitted', v_uid, p_remarks);
        PERFORM public.finance_write_audit('expense_submitted', 'expense_transactions', p_expense_id::TEXT,
            jsonb_build_object('status', v_exp.status), jsonb_build_object('status', 'submitted'), p_remarks);
        RETURN jsonb_build_object('success', true, 'status', 'submitted');
    END IF;

    IF p_action = 'cancelled' THEN
        IF v_exp.status IN ('paid', 'cancelled') THEN
            RAISE EXCEPTION 'Paid or already cancelled expenses cannot be cancelled.';
        END IF;
        UPDATE public.expense_transactions SET status = 'cancelled', rejection_reason = p_remarks WHERE id = p_expense_id;
        INSERT INTO public.finance_approvals (entity_type, entity_id, action, actor_id, remarks)
        VALUES ('expense', p_expense_id, 'cancelled', v_uid, p_remarks);
        PERFORM public.finance_write_audit('expense_cancelled', 'expense_transactions', p_expense_id::TEXT,
            jsonb_build_object('status', v_exp.status), jsonb_build_object('status', 'cancelled'), p_remarks);
        RETURN jsonb_build_object('success', true, 'status', 'cancelled');
    END IF;

    IF p_action IN ('under_review', 'approved', 'rejected', 'returned') THEN
        IF NOT public.is_finance_admin() THEN
            RAISE EXCEPTION 'Only Finance Administrators can review, approve, reject, or return expenditure requests.';
        END IF;
        IF v_exp.requested_by = v_uid THEN
            RAISE EXCEPTION 'Self-approval is prohibited: you cannot approve or review your own expenditure request.';
        END IF;

        IF p_action IN ('rejected', 'returned') THEN
            IF NULLIF(TRIM(COALESCE(p_remarks, '')), '') IS NULL THEN
                RAISE EXCEPTION 'A rejection/return reason is mandatory.';
            END IF;
            UPDATE public.expense_transactions SET status = p_action, rejection_reason = p_remarks WHERE id = p_expense_id;
            INSERT INTO public.finance_approvals (entity_type, entity_id, action, actor_id, remarks)
            VALUES ('expense', p_expense_id, p_action, v_uid, p_remarks);
            PERFORM public.finance_write_audit('expense_' || p_action, 'expense_transactions', p_expense_id::TEXT,
                jsonb_build_object('status', v_exp.status), jsonb_build_object('status', p_action, 'reason', p_remarks), p_remarks);
            RETURN jsonb_build_object('success', true, 'status', p_action);
        END IF;

        IF p_action = 'under_review' THEN
            UPDATE public.expense_transactions SET status = 'under_review' WHERE id = p_expense_id;
            INSERT INTO public.finance_approvals (entity_type, entity_id, action, actor_id, remarks)
            VALUES ('expense', p_expense_id, 'reviewed', v_uid, p_remarks);
            PERFORM public.finance_write_audit('expense_under_review', 'expense_transactions', p_expense_id::TEXT,
                jsonb_build_object('status', v_exp.status), jsonb_build_object('status', 'under_review'), p_remarks);
            RETURN jsonb_build_object('success', true, 'status', 'under_review');
        END IF;

        -- Approve: verify available fund balance
        v_avail := public.finance_get_fund_balance(v_exp.fund_id);
        IF v_avail < v_exp.amount_requested THEN
            RAISE EXCEPTION 'Insufficient fund balance (Available: %, Requested: %).', v_avail, v_exp.amount_requested;
        END IF;

        SELECT second_approver_threshold, enable_dual_approver INTO v_threshold, v_dual_enabled FROM public.finance_settings LIMIT 1;
        IF COALESCE(v_dual_enabled, false) AND v_exp.amount_requested >= COALESCE(v_threshold, 10000) THEN
            SELECT EXISTS (
                SELECT 1 FROM public.finance_approvals
                WHERE entity_type = 'expense' AND entity_id = p_expense_id AND action = 'approved' AND approval_stage = 1
            ) INTO v_stage1_exists;

            IF NOT v_stage1_exists THEN
                INSERT INTO public.finance_approvals (entity_type, entity_id, approval_stage, action, actor_id, remarks)
                VALUES ('expense', p_expense_id, 1, 'approved', v_uid, COALESCE(p_remarks, 'Stage 1 approved'));
                UPDATE public.expense_transactions SET status = 'under_review' WHERE id = p_expense_id;
                PERFORM public.finance_write_audit('expense_stage1_approved', 'expense_transactions', p_expense_id::TEXT,
                    jsonb_build_object('status', v_exp.status), jsonb_build_object('status', 'under_review'), p_remarks);
                RETURN jsonb_build_object('success', true, 'status', 'under_review', 'awaiting_second_approver', true);
            ELSE
                IF EXISTS (
                    SELECT 1 FROM public.finance_approvals
                    WHERE entity_type = 'expense' AND entity_id = p_expense_id AND action = 'approved' AND approval_stage = 1 AND actor_id = v_uid
                ) THEN
                    RAISE EXCEPTION 'A second, distinct Finance Admin must complete Stage 2 approval for expenses >= %.', v_threshold;
                END IF;
            END IF;
        END IF;

        UPDATE public.expense_transactions SET status = 'approved' WHERE id = p_expense_id;
        INSERT INTO public.finance_approvals (entity_type, entity_id, approval_stage, action, actor_id, remarks)
        VALUES ('expense', p_expense_id, CASE WHEN v_stage1_exists THEN 2 ELSE 1 END, 'approved', v_uid, p_remarks);
        PERFORM public.finance_write_audit('expense_approved', 'expense_transactions', p_expense_id::TEXT,
            jsonb_build_object('status', v_exp.status), jsonb_build_object('status', 'approved'), p_remarks);
        RETURN jsonb_build_object('success', true, 'status', 'approved');
    END IF;

    -- Payment recording & Ledger posting (funds deducted strictly here!)
    IF p_action = 'paid' THEN
        IF v_exp.status <> 'approved' THEN
            RAISE EXCEPTION 'Only Approved expenditures can be paid and posted to the ledger.';
        END IF;

        v_final_paid := COALESCE(p_amount_paid, v_exp.amount_requested);
        IF v_final_paid <= 0 THEN
            RAISE EXCEPTION 'Paid amount must be greater than zero.';
        END IF;

        v_avail := public.finance_get_fund_balance(v_exp.fund_id);
        IF v_avail < v_final_paid THEN
            RAISE EXCEPTION 'Insufficient available fund balance to record payment (Available: %, Paid: %).', v_avail, v_final_paid;
        END IF;

        v_final_mode := COALESCE(p_payment_mode, v_exp.payment_mode, 'UPI');
        SELECT id INTO v_cash_acct_id FROM public.chart_of_accounts WHERE account_code = '1000' LIMIT 1;
        SELECT id INTO v_bank_acct_id FROM public.chart_of_accounts WHERE account_code = '1010' LIMIT 1;

        IF COALESCE(p_bank_account_id, v_exp.bank_account_id) IS NOT NULL THEN
            SELECT linked_gl_account_id INTO v_pay_acct_id FROM public.bank_accounts WHERE id = COALESCE(p_bank_account_id, v_exp.bank_account_id);
        END IF;
        IF v_pay_acct_id IS NULL THEN
            v_pay_acct_id := CASE WHEN v_final_mode = 'Cash' THEN v_cash_acct_id ELSE v_bank_acct_id END;
        END IF;

        SELECT linked_account_id INTO v_exp_acct_id FROM public.expense_categories WHERE id = v_exp.expense_category_id;
        IF v_exp_acct_id IS NULL THEN
            SELECT id INTO v_exp_acct_id FROM public.chart_of_accounts WHERE account_code = '5000' LIMIT 1;
        END IF;

        v_je_no := public.finance_next_number('journal', public.finance_fy_for_date(COALESCE(p_payment_date, CURRENT_DATE)));
        IF EXISTS (
            SELECT 1 FROM public.finance_settings
            WHERE public.finance_fy_for_date(COALESCE(p_payment_date, CURRENT_DATE)) = ANY(closed_financial_years)
        ) THEN
            RAISE EXCEPTION 'Financial year % is closed. Choose a valid payment date.', public.finance_fy_for_date(COALESCE(p_payment_date, CURRENT_DATE));
        END IF;

        INSERT INTO public.journal_entries (
            entry_number, entry_date, financial_year, source_type, source_id, description, status, posted_by
        ) VALUES (
            v_je_no, COALESCE(p_payment_date, CURRENT_DATE), public.finance_fy_for_date(COALESCE(p_payment_date, CURRENT_DATE)), 'expense', p_expense_id,
            'Expense Payment ' || v_exp.expense_number || ' - ' || v_exp.vendor_name || ' (' || v_exp.purpose || ')',
            'posted', v_uid
        )
        RETURNING id INTO v_je_id;

        INSERT INTO public.journal_lines (journal_entry_id, line_order, account_id, fund_id, project_id, line_memo, debit_amount, credit_amount)
        VALUES
            (v_je_id, 1, v_exp_acct_id, v_exp.fund_id, v_exp.project_id, v_exp.purpose, v_final_paid, 0),
            (v_je_id, 2, v_pay_acct_id, v_exp.fund_id, v_exp.project_id, 'Paid to ' || v_exp.vendor_name || ' via ' || v_final_mode, 0, v_final_paid);

        UPDATE public.expense_transactions
        SET
            status = 'paid',
            amount_paid = v_final_paid,
            payment_mode = v_final_mode,
            payment_reference = COALESCE(NULLIF(TRIM(p_payment_reference), ''), payment_reference),
            bank_account_id = COALESCE(p_bank_account_id, bank_account_id),
            payment_date = COALESCE(p_payment_date, CURRENT_DATE),
            financial_year = public.finance_fy_for_date(COALESCE(p_payment_date, CURRENT_DATE)),
            journal_entry_id = v_je_id
        WHERE id = p_expense_id;

        INSERT INTO public.finance_approvals (entity_type, entity_id, action, actor_id, remarks)
        VALUES ('expense', p_expense_id, 'paid', v_uid, COALESCE(p_remarks, 'Payment recorded & posted'));

        PERFORM public.finance_write_audit(
            'expense_paid', 'expense_transactions', p_expense_id::TEXT,
            jsonb_build_object('status', v_exp.status),
            jsonb_build_object('status', 'paid', 'amount_paid', v_final_paid, 'journal_entry_id', v_je_id),
            p_remarks
        );
        RETURN jsonb_build_object('success', true, 'status', 'paid', 'journal_entry_id', v_je_id);
    END IF;

    RAISE EXCEPTION 'Unsupported action: %', p_action;
END;
$$;

-- Atomic RPC 3: Approve & Post Inter-Fund Transfer
CREATE OR REPLACE FUNCTION public.finance_process_fund_transfer(
    p_transfer_id UUID,
    p_action TEXT,
    p_remarks TEXT DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_tr RECORD;
    v_avail NUMERIC(14,2);
    v_from_fund RECORD;
    v_je_id UUID;
    v_je_no TEXT;
    v_equity_acct_id UUID;
BEGIN
    IF v_uid IS NULL OR NOT public.is_finance_admin() THEN
        RAISE EXCEPTION 'Only Finance Administrators can approve or reject fund transfers.';
    END IF;

    SELECT * INTO v_tr FROM public.fund_transfers WHERE id = p_transfer_id FOR UPDATE;
    IF v_tr IS NULL THEN
        RAISE EXCEPTION 'Fund transfer record not found.';
    END IF;

    IF v_tr.requested_by = v_uid THEN
        RAISE EXCEPTION 'Self-approval is prohibited for fund transfers.';
    END IF;

    IF p_action = 'rejected' THEN
        IF NULLIF(TRIM(COALESCE(p_remarks, '')), '') IS NULL THEN
            RAISE EXCEPTION 'Rejection reason is required.';
        END IF;
        UPDATE public.fund_transfers SET status = 'rejected', rejection_reason = p_remarks, updated_at = NOW() WHERE id = p_transfer_id;
        INSERT INTO public.finance_approvals (entity_type, entity_id, action, actor_id, remarks)
        VALUES ('fund_transfer', p_transfer_id, 'rejected', v_uid, p_remarks);
        PERFORM public.finance_write_audit('transfer_rejected', 'fund_transfers', p_transfer_id::TEXT,
            jsonb_build_object('status', v_tr.status), jsonb_build_object('status', 'rejected'), p_remarks);
        RETURN jsonb_build_object('success', true, 'status', 'rejected');
    END IF;

    IF p_action <> 'approved' THEN
        RAISE EXCEPTION 'Unsupported transfer action: %', p_action;
    END IF;

    SELECT * INTO v_from_fund FROM public.funds WHERE id = v_tr.from_fund_id;
    IF v_from_fund.is_restricted THEN
        RAISE EXCEPTION 'Source fund "%" is restricted and cannot be transferred out without lifting restriction.', v_from_fund.name;
    END IF;

    v_avail := public.finance_get_fund_balance(v_tr.from_fund_id);
    IF v_avail < v_tr.amount THEN
        RAISE EXCEPTION 'Insufficient balance in source fund (Available: %, Transfer: %).', v_avail, v_tr.amount;
    END IF;

    SELECT id INTO v_equity_acct_id FROM public.chart_of_accounts WHERE account_code = '3000' LIMIT 1;
    v_je_no := public.finance_next_number('journal', v_tr.financial_year);
    INSERT INTO public.journal_entries (
        entry_number, entry_date, financial_year, source_type, source_id, description, status, posted_by
    ) VALUES (
        v_je_no, v_tr.transfer_date, v_tr.financial_year, 'fund_transfer', p_transfer_id,
        'Inter-Fund Transfer ' || v_tr.transfer_number || ': ' || v_tr.reason, 'posted', v_uid
    )
    RETURNING id INTO v_je_id;

    INSERT INTO public.journal_lines (journal_entry_id, line_order, account_id, fund_id, line_memo, debit_amount, credit_amount)
    VALUES
        (v_je_id, 1, v_equity_acct_id, v_tr.from_fund_id, 'Transfer Out: ' || v_tr.reason, v_tr.amount, 0),
        (v_je_id, 2, v_equity_acct_id, v_tr.to_fund_id, 'Transfer In: ' || v_tr.reason, 0, v_tr.amount);

    UPDATE public.fund_transfers
    SET status = 'posted', approved_by = v_uid, journal_entry_id = v_je_id, updated_at = NOW()
    WHERE id = p_transfer_id;

    INSERT INTO public.finance_approvals (entity_type, entity_id, action, actor_id, remarks)
    VALUES ('fund_transfer', p_transfer_id, 'approved', v_uid, p_remarks);
    PERFORM public.finance_write_audit('transfer_posted', 'fund_transfers', p_transfer_id::TEXT,
        jsonb_build_object('status', v_tr.status), jsonb_build_object('status', 'posted', 'journal_entry_id', v_je_id), p_remarks);

    RETURN jsonb_build_object('success', true, 'status', 'posted', 'journal_entry_id', v_je_id);
END;
$$;

-- Atomic RPC 4: Reverse a Posted Journal Entry (with mandatory reason)
CREATE OR REPLACE FUNCTION public.finance_reverse_journal_entry(
    p_entry_id UUID,
    p_reason TEXT
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_orig RECORD;
    v_rev_id UUID;
    v_rev_no TEXT;
BEGIN
    IF v_uid IS NULL OR NOT public.is_finance_admin() THEN
        RAISE EXCEPTION 'Only Finance Administrators can reverse posted journal entries.';
    END IF;
    IF NULLIF(TRIM(COALESCE(p_reason, '')), '') IS NULL THEN
        RAISE EXCEPTION 'A reversal reason is mandatory.';
    END IF;

    SELECT * INTO v_orig FROM public.journal_entries WHERE id = p_entry_id FOR UPDATE;
    IF v_orig IS NULL THEN
        RAISE EXCEPTION 'Journal entry not found.';
    END IF;
    IF v_orig.status = 'reversed' THEN
        RAISE EXCEPTION 'This journal entry has already been reversed.';
    END IF;

    v_rev_no := public.finance_next_number('journal', v_orig.financial_year);
    INSERT INTO public.journal_entries (
        entry_number, entry_date, financial_year, source_type, source_id, description,
        status, reversed_entry_id, reversal_reason, posted_by
    ) VALUES (
        v_rev_no, CURRENT_DATE, v_orig.financial_year, 'reversal', v_orig.id,
        'REVERSAL of ' || v_orig.entry_number || ': ' || p_reason,
        'posted', v_orig.id, p_reason, v_uid
    )
    RETURNING id INTO v_rev_id;

    INSERT INTO public.journal_lines (journal_entry_id, line_order, account_id, fund_id, project_id, line_memo, debit_amount, credit_amount)
    SELECT v_rev_id, line_order, account_id, fund_id, project_id,
           'Reversal: ' || COALESCE(line_memo, ''), credit_amount, debit_amount
    FROM public.journal_lines
    WHERE journal_entry_id = p_entry_id;

    UPDATE public.journal_entries SET status = 'reversed' WHERE id = p_entry_id;

    PERFORM set_config('phdy.finance_rpc', '1', true);

    IF v_orig.source_type = 'income' AND v_orig.source_id IS NOT NULL THEN
        UPDATE public.income_transactions SET approval_status = 'cancelled', rejection_reason = 'Reversed: ' || p_reason WHERE id = v_orig.source_id;
    ELSIF v_orig.source_type = 'expense' AND v_orig.source_id IS NOT NULL THEN
        UPDATE public.expense_transactions SET status = 'cancelled', rejection_reason = 'Reversed: ' || p_reason WHERE id = v_orig.source_id;
    END IF;

    PERFORM public.finance_write_audit('journal_reversed', 'journal_entries', p_entry_id::TEXT,
        jsonb_build_object('status', 'posted'), jsonb_build_object('status', 'reversed', 'reversal_entry_id', v_rev_id), p_reason);

    RETURN jsonb_build_object('success', true, 'reversal_entry_id', v_rev_id, 'reversal_entry_number', v_rev_no);
END;
$$;

-- Atomic RPC 5: Post Opening Balance or Adjustment Journal Entry (Finance Admin only)
CREATE OR REPLACE FUNCTION public.finance_post_manual_journal(
    p_source_type TEXT,
    p_entry_date DATE,
    p_financial_year TEXT,
    p_description TEXT,
    p_debit_account_id UUID,
    p_credit_account_id UUID,
    p_amount NUMERIC,
    p_fund_id UUID DEFAULT NULL,
    p_project_id UUID DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_je_id UUID;
    v_je_no TEXT;
BEGIN
    IF v_uid IS NULL OR NOT public.is_finance_admin() THEN
        RAISE EXCEPTION 'Only Finance Administrators can post opening balances or adjustments.';
    END IF;
    IF p_source_type NOT IN ('opening_balance', 'adjustment') THEN
        RAISE EXCEPTION 'Source type must be opening_balance or adjustment.';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Amount must be positive.';
    END IF;
    IF p_debit_account_id = p_credit_account_id THEN
        RAISE EXCEPTION 'Debit and credit accounts must be distinct.';
    END IF;

    DECLARE
        v_eff_fy TEXT := COALESCE(NULLIF(TRIM(p_financial_year), ''), public.finance_fy_for_date(p_entry_date));
    BEGIN
        v_je_no := public.finance_next_number('journal', v_eff_fy);
        INSERT INTO public.journal_entries (
            entry_number, entry_date, financial_year, source_type, description, status, posted_by
        ) VALUES (
            v_je_no, p_entry_date, v_eff_fy, p_source_type, p_description, 'posted', v_uid
        )
        RETURNING id INTO v_je_id;

        INSERT INTO public.journal_lines (journal_entry_id, line_order, account_id, fund_id, project_id, line_memo, debit_amount, credit_amount)
        VALUES
            (v_je_id, 1, p_debit_account_id, p_fund_id, p_project_id, p_description, p_amount, 0),
            (v_je_id, 2, p_credit_account_id, p_fund_id, p_project_id, p_description, 0, p_amount);

        PERFORM public.finance_write_audit('manual_journal_' || p_source_type, 'journal_entries', v_je_id::TEXT,
            NULL, jsonb_build_object('entry_number', v_je_no, 'amount', p_amount, 'financial_year', v_eff_fy), p_description);

        RETURN jsonb_build_object('success', true, 'journal_entry_id', v_je_id, 'entry_number', v_je_no);
    END;
END;
$$;

-- Atomic RPC 6: Close a Financial Year (Transfers Net Income/Expense to General Corpus 3000 & locks FY)
CREATE OR REPLACE FUNCTION public.finance_close_financial_year(p_financial_year TEXT)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_settings RECORD;
    v_corpus_id UUID;
    v_net_surplus NUMERIC(14,2) := 0;
    v_je_id UUID;
    v_je_no TEXT;
BEGIN
    IF v_uid IS NULL OR NOT public.is_finance_admin() THEN
        RAISE EXCEPTION 'Only Finance Administrators can close a financial year.';
    END IF;

    SELECT * INTO v_settings FROM public.finance_settings LIMIT 1 FOR UPDATE;
    IF v_settings IS NOT NULL AND p_financial_year = ANY(v_settings.closed_financial_years) THEN
        RAISE EXCEPTION 'Financial year % is already closed.', p_financial_year;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.income_transactions
        WHERE financial_year = p_financial_year AND approval_status IN ('submitted', 'under_review', 'approved')
    ) OR EXISTS (
        SELECT 1 FROM public.expense_transactions
        WHERE financial_year = p_financial_year AND status IN ('submitted', 'under_review', 'approved')
    ) THEN
        RAISE EXCEPTION 'Cannot close financial year % while pending approvals or approved-unpaid items remain.', p_financial_year;
    END IF;

    SELECT id INTO v_corpus_id FROM public.chart_of_accounts WHERE account_code = '3000' LIMIT 1;

    SELECT
        COALESCE(SUM(CASE WHEN coa.account_type = 'income' THEN jl.credit_amount - jl.debit_amount ELSE 0 END), 0)
        - COALESCE(SUM(CASE WHEN coa.account_type = 'expense' THEN jl.debit_amount - jl.credit_amount ELSE 0 END), 0)
    INTO v_net_surplus
    FROM public.journal_lines jl
    JOIN public.journal_entries je ON je.id = jl.journal_entry_id
    JOIN public.chart_of_accounts coa ON coa.id = jl.account_id
    WHERE je.financial_year = p_financial_year AND je.status = 'posted';

    v_je_no := public.finance_next_number('journal', p_financial_year);
    IF v_net_surplus <> 0 THEN
        INSERT INTO public.journal_entries (
            entry_number, entry_date, financial_year, source_type, description, status, posted_by
        ) VALUES (
            v_je_no, CURRENT_DATE, p_financial_year, 'year_close',
            'Financial Year Closing Entry for FY ' || p_financial_year, 'posted', v_uid
        )
        RETURNING id INTO v_je_id;

        IF v_net_surplus > 0 THEN
            INSERT INTO public.journal_lines (journal_entry_id, line_order, account_id, line_memo, debit_amount, credit_amount)
            VALUES
                (v_je_id, 1, (SELECT id FROM public.chart_of_accounts WHERE account_code = '4000' LIMIT 1), 'Year-end Income Summary Close', v_net_surplus, 0),
                (v_je_id, 2, v_corpus_id, 'Transfer Surplus to General Corpus', 0, v_net_surplus);
        ELSE
            INSERT INTO public.journal_lines (journal_entry_id, line_order, account_id, line_memo, debit_amount, credit_amount)
            VALUES
                (v_je_id, 1, v_corpus_id, 'Transfer Deficit to General Corpus', ABS(v_net_surplus), 0),
                (v_je_id, 2, (SELECT id FROM public.chart_of_accounts WHERE account_code = '5000' LIMIT 1), 'Year-end Expense Summary Close', 0, ABS(v_net_surplus));
        END IF;
    END IF;

    IF v_settings IS NOT NULL THEN
        UPDATE public.finance_settings
        SET closed_financial_years = array_append(closed_financial_years, p_financial_year),
            updated_by = v_uid,
            updated_at = NOW()
        WHERE id = v_settings.id;
    END IF;

    PERFORM public.finance_write_audit('financial_year_closed', 'finance_settings', p_financial_year,
        NULL, jsonb_build_object('net_surplus', v_net_surplus, 'closing_je', v_je_no), 'Annual Financial Year Close');

    RETURN jsonb_build_object('success', true, 'financial_year', p_financial_year, 'net_surplus', v_net_surplus, 'journal_entry_id', v_je_id);
END;
$$;

-- Helper: treat generic non-UTR placeholder values (e.g., Cash, N/A, UPI, -, 0) as NULL
CREATE OR REPLACE FUNCTION public.finance_normalize_payment_ref(p_ref TEXT)
RETURNS TEXT
IMMUTABLE
LANGUAGE plpgsql
AS $$
DECLARE
    v_trimmed TEXT := TRIM(COALESCE(p_ref, ''));
    v_norm TEXT;
BEGIN
    IF v_trimmed = '' OR v_trimmed ~ '^[0\-_./\s]+$' THEN
        RETURN NULL;
    END IF;
    v_norm := REGEXP_REPLACE(LOWER(v_trimmed), '\s+', ' ', 'g');
    IF v_norm = ANY (ARRAY[
        'na', 'n/a', 'n.a', 'n.a.', 'nil', 'none', 'null', 'no', 'noref', 'no ref', 'no utr',
        'not available', 'not applicable', 'pending', 'unknown', 'blank', 'empty',
        'cash', 'by cash', 'in cash', 'cash paid', 'cash payment', 'hand', 'by hand',
        'direct', 'self', 'offline', 'upi', 'online', 'bank', 'bank transfer',
        'neft', 'rtgs', 'imps', 'cheque', 'check', 'gpay', 'google pay', 'googlepay',
        'phonepe', 'phone pe', 'paytm', 'bhim', 'other', 'test', 'same', 'paid', 'done', 'ok', 'yes'
    ]) THEN
        RETURN NULL;
    END IF;
    RETURN v_trimmed;
END;
$$;

-- Atomic RPC 7: Create Income / Donation Entry (guarantees profile, donor, receipt, approval queue & audit)
CREATE OR REPLACE FUNCTION public.finance_create_income_entry(
    p_transaction_date DATE,
    p_fund_id UUID,
    p_payer_display_name TEXT,
    p_amount NUMERIC,
    p_payment_mode TEXT,
    p_purpose TEXT,
    p_income_category_id UUID DEFAULT NULL,
    p_project_id UUID DEFAULT NULL,
    p_member_id UUID DEFAULT NULL,
    p_donor_type TEXT DEFAULT 'individual',
    p_donor_phone TEXT DEFAULT NULL,
    p_donor_email TEXT DEFAULT NULL,
    p_donor_org TEXT DEFAULT NULL,
    p_is_member_contribution BOOLEAN DEFAULT false,
    p_contribution_month TEXT DEFAULT NULL,
    p_payment_reference TEXT DEFAULT NULL,
    p_deposit_bank_account_id UUID DEFAULT NULL,
    p_description TEXT DEFAULT NULL,
    p_is_published BOOLEAN DEFAULT true,
    p_submit_immediately BOOLEAN DEFAULT true
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_clean_ref TEXT := public.finance_normalize_payment_ref(p_payment_reference);
    v_dup RECORD;
    v_fin_year TEXT;
    v_yr_num INTEGER;
    v_mo_num INTEGER;
    v_receipt_no TEXT;
    v_donor_id UUID := NULL;
    v_status TEXT;
    v_row public.income_transactions%ROWTYPE;
BEGIN
    IF v_uid IS NULL OR NOT public.is_finance_officer_or_admin() THEN
        RAISE EXCEPTION 'Unauthorized: Finance Officer or Finance Admin access is required to record income.';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Amount must be greater than zero.';
    END IF;

    IF NULLIF(TRIM(COALESCE(p_payer_display_name, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Donor or member name is required.';
    END IF;

    IF NULLIF(TRIM(COALESCE(p_purpose, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Purpose is required.';
    END IF;

    PERFORM public.finance_ensure_caller_profile();

    IF v_clean_ref IS NOT NULL THEN
        SELECT receipt_number, payer_display_name, amount, transaction_date
        INTO v_dup
        FROM public.income_transactions
        WHERE LOWER(TRIM(payment_reference)) = LOWER(v_clean_ref)
          AND approval_status NOT IN ('rejected', 'cancelled')
        LIMIT 1;
        IF v_dup.receipt_number IS NOT NULL THEN
            RAISE EXCEPTION 'Duplicate payment reference detected (already recorded on Receipt % for %, Rs. % on %). Leave UTR blank for Cash/no UTR or add a unique suffix.',
                v_dup.receipt_number, v_dup.payer_display_name, v_dup.amount, v_dup.transaction_date;
        END IF;
    END IF;

    v_fin_year := public.finance_fy_for_date(p_transaction_date);
    IF EXISTS (
        SELECT 1 FROM public.finance_settings WHERE v_fin_year = ANY(closed_financial_years)
    ) THEN
        RAISE EXCEPTION 'Financial year % is closed. Cannot log income for Date Received %.', v_fin_year, p_transaction_date;
    END IF;

    v_receipt_no := public.finance_next_number('income', v_fin_year);

    IF NOT p_is_member_contribution
       OR NULLIF(TRIM(COALESCE(p_donor_phone, '')), '') IS NOT NULL
       OR NULLIF(TRIM(COALESCE(p_donor_email, '')), '') IS NOT NULL THEN
        INSERT INTO public.donors (
            donor_type, full_name, organization_name, phone, email, member_id, is_confidential, created_by
        ) VALUES (
            COALESCE(NULLIF(TRIM(p_donor_type), ''), CASE WHEN p_is_member_contribution THEN 'member' ELSE 'individual' END),
            TRIM(p_payer_display_name),
            NULLIF(TRIM(COALESCE(p_donor_org, '')), ''),
            NULLIF(TRIM(COALESCE(p_donor_phone, '')), ''),
            NULLIF(TRIM(COALESCE(p_donor_email, '')), ''),
            p_member_id,
            true,
            v_uid
        )
        RETURNING id INTO v_donor_id;
    END IF;

    v_status := CASE WHEN p_submit_immediately = false THEN 'draft' ELSE 'submitted' END;

    INSERT INTO public.income_transactions (
        receipt_number, transaction_date, financial_year, fund_id, income_category_id, project_id,
        donor_id, member_id, payer_display_name, contribution_month, is_member_contribution,
        amount, payment_mode, payment_reference, deposit_bank_account_id, purpose, description,
        received_by, approval_status, is_published, created_by
    ) VALUES (
        v_receipt_no, p_transaction_date, v_fin_year, p_fund_id, p_income_category_id, p_project_id,
        v_donor_id, p_member_id, TRIM(p_payer_display_name), NULLIF(TRIM(COALESCE(p_contribution_month, '')), ''),
        COALESCE(p_is_member_contribution, false), p_amount, p_payment_mode, v_clean_ref, p_deposit_bank_account_id,
        TRIM(p_purpose), NULLIF(TRIM(COALESCE(p_description, '')), ''),
        v_uid, v_status, COALESCE(p_is_published, false), v_uid
    )
    RETURNING * INTO v_row;

    INSERT INTO public.finance_approvals (
        entity_type, entity_id, approval_stage, action, actor_id, remarks
    ) VALUES (
        'income', v_row.id, 1, 'submitted', v_uid, 'Income entry ' || v_receipt_no || ' logged'
    );

    PERFORM public.finance_write_audit(
        'income_created', 'income_transactions', v_row.id::TEXT,
        NULL, jsonb_build_object('receipt_number', v_receipt_no, 'amount', p_amount, 'status', v_status),
        'Income entry logged'
    );

    RETURN to_jsonb(v_row);
END;
$$;

-- Atomic RPC 8: Create Expenditure Request
CREATE OR REPLACE FUNCTION public.finance_create_expense_request(
    p_expense_date DATE,
    p_fund_id UUID,
    p_expense_category_id UUID,
    p_vendor_name TEXT,
    p_purpose TEXT,
    p_amount_requested NUMERIC,
    p_project_id UUID DEFAULT NULL,
    p_resolution_id TEXT DEFAULT NULL,
    p_description TEXT DEFAULT NULL,
    p_payment_mode TEXT DEFAULT 'UPI',
    p_bill_number TEXT DEFAULT NULL,
    p_is_published BOOLEAN DEFAULT true,
    p_submit_now BOOLEAN DEFAULT true
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_fin_year TEXT;
    v_yr_num INTEGER;
    v_mo_num INTEGER;
    v_exp_no TEXT;
    v_status TEXT;
    v_row public.expense_transactions%ROWTYPE;
BEGIN
    IF v_uid IS NULL OR NOT public.is_finance_officer_or_admin() THEN
        RAISE EXCEPTION 'Unauthorized: Finance Officer or Finance Admin access is required to record expenses.';
    END IF;

    IF p_amount_requested IS NULL OR p_amount_requested <= 0 THEN
        RAISE EXCEPTION 'Requested amount must be greater than zero.';
    END IF;

    PERFORM public.finance_ensure_caller_profile();

    v_fin_year := public.finance_fy_for_date(p_expense_date);
    IF EXISTS (
        SELECT 1 FROM public.finance_settings WHERE v_fin_year = ANY(closed_financial_years)
    ) THEN
        RAISE EXCEPTION 'Financial year % is closed. Cannot create expense request for date %.', v_fin_year, p_expense_date;
    END IF;

    v_exp_no := public.finance_next_number('expense', v_fin_year);
    v_status := CASE WHEN p_submit_now THEN 'submitted' ELSE 'draft' END;

    INSERT INTO public.expense_transactions (
        expense_number, project_id, fund_id, expense_category_id, resolution_id, requested_by,
        vendor_name, purpose, description, amount_requested, expense_date, financial_year,
        payment_mode, bill_number, status, is_published
    ) VALUES (
        v_exp_no, p_project_id, p_fund_id, p_expense_category_id, NULLIF(TRIM(COALESCE(p_resolution_id, '')), ''), v_uid,
        TRIM(p_vendor_name), TRIM(p_purpose), NULLIF(TRIM(COALESCE(p_description, '')), ''), p_amount_requested,
        p_expense_date, v_fin_year, COALESCE(NULLIF(TRIM(p_payment_mode), ''), 'UPI'),
        NULLIF(TRIM(COALESCE(p_bill_number, '')), ''), v_status, COALESCE(p_is_published, false)
    )
    RETURNING * INTO v_row;

    IF p_submit_now THEN
        INSERT INTO public.finance_approvals (
            entity_type, entity_id, approval_stage, action, actor_id, remarks
        ) VALUES (
            'expense', v_row.id, 1, 'submitted', v_uid, 'Submitted expenditure request ' || v_exp_no
        );
    END IF;

    PERFORM public.finance_write_audit(
        'expense_created', 'expense_transactions', v_row.id::TEXT,
        NULL, jsonb_build_object('expense_number', v_exp_no, 'amount_requested', p_amount_requested, 'status', v_status),
        'Expenditure request created'
    );

    RETURN to_jsonb(v_row);
END;
$$;

-- Atomic RPC 9: Toggle public transparency flag safely on any income/expense row
CREATE OR REPLACE FUNCTION public.finance_toggle_publish(
    p_kind TEXT,
    p_id UUID,
    p_published BOOLEAN
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL OR NOT public.is_finance_officer_or_admin() THEN
        RAISE EXCEPTION 'Unauthorized: Finance staff access required.';
    END IF;

    IF p_kind = 'income' THEN
        UPDATE public.income_transactions
        SET is_published = p_published, updated_at = NOW()
        WHERE id = p_id;
    ELSIF p_kind = 'expense' THEN
        UPDATE public.expense_transactions
        SET is_published = p_published, updated_at = NOW()
        WHERE id = p_id;
    ELSE
        RAISE EXCEPTION 'Unsupported transaction kind: %', p_kind;
    END IF;

    RETURN jsonb_build_object('success', true, 'is_published', p_published);
END;
$$;

-- ==============================================================================
-- MIGRATION 004: PRIVATE STORAGE BUCKET & ROW LEVEL SECURITY (RLS)
-- ==============================================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('finance-documents', 'finance-documents', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Finance staff upload finance documents" ON storage.objects;
CREATE POLICY "Finance staff upload finance documents"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'finance-documents' AND public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "Finance staff read all finance documents" ON storage.objects;
CREATE POLICY "Finance staff read all finance documents"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'finance-documents' AND public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "PHDY members read published non-confidential documents" ON storage.objects;
CREATE POLICY "PHDY members read published non-confidential documents"
ON storage.objects FOR SELECT TO authenticated
USING (
    bucket_id = 'finance-documents'
    AND public.is_phdy_member_or_above()
    AND EXISTS (
        SELECT 1 FROM public.finance_attachments a
        WHERE a.storage_path = name AND a.is_published = true AND a.is_confidential = false
    )
);

-- Enable RLS across all 25 finance tables
ALTER TABLE public.finance_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_approval_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chart_of_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.income_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.income_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.income_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_audit_logs ENABLE ROW LEVEL SECURITY;

-- Policies
DROP POLICY IF EXISTS "fin_perms_read" ON public.finance_permissions;
CREATE POLICY "fin_perms_read" ON public.finance_permissions FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());

DROP POLICY IF EXISTS "fin_roles_read" ON public.finance_user_roles;
CREATE POLICY "fin_roles_read" ON public.finance_user_roles FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_finance_officer_or_admin());
DROP POLICY IF EXISTS "fin_roles_admin_write" ON public.finance_user_roles;
CREATE POLICY "fin_roles_admin_write" ON public.finance_user_roles FOR ALL TO authenticated
USING (public.is_finance_admin() AND user_id <> auth.uid())
WITH CHECK (public.is_finance_admin() AND user_id <> auth.uid());

DROP POLICY IF EXISTS "fin_limits_read" ON public.finance_approval_limits;
CREATE POLICY "fin_limits_read" ON public.finance_approval_limits FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());
DROP POLICY IF EXISTS "fin_limits_admin" ON public.finance_approval_limits;
CREATE POLICY "fin_limits_admin" ON public.finance_approval_limits FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_settings_read" ON public.finance_settings;
CREATE POLICY "fin_settings_read" ON public.finance_settings FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());
DROP POLICY IF EXISTS "fin_settings_admin" ON public.finance_settings;
CREATE POLICY "fin_settings_admin" ON public.finance_settings FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_coa_read" ON public.chart_of_accounts;
CREATE POLICY "fin_coa_read" ON public.chart_of_accounts FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());
DROP POLICY IF EXISTS "fin_coa_admin" ON public.chart_of_accounts;
CREATE POLICY "fin_coa_admin" ON public.chart_of_accounts FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_sources_read" ON public.fund_sources;
CREATE POLICY "fin_sources_read" ON public.fund_sources FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());
DROP POLICY IF EXISTS "fin_sources_admin" ON public.fund_sources;
CREATE POLICY "fin_sources_admin" ON public.fund_sources FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_funds_read" ON public.funds;
CREATE POLICY "fin_funds_read" ON public.funds FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());
DROP POLICY IF EXISTS "fin_funds_admin" ON public.funds;
CREATE POLICY "fin_funds_admin" ON public.funds FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_inc_cat_read" ON public.income_categories;
CREATE POLICY "fin_inc_cat_read" ON public.income_categories FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());
DROP POLICY IF EXISTS "fin_inc_cat_admin" ON public.income_categories;
CREATE POLICY "fin_inc_cat_admin" ON public.income_categories FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_exp_cat_read" ON public.expense_categories;
CREATE POLICY "fin_exp_cat_read" ON public.expense_categories FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());
DROP POLICY IF EXISTS "fin_exp_cat_admin" ON public.expense_categories;
CREATE POLICY "fin_exp_cat_admin" ON public.expense_categories FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_projects_read" ON public.finance_projects;
CREATE POLICY "fin_projects_read" ON public.finance_projects FOR SELECT TO authenticated
USING (public.is_finance_officer_or_admin() OR (public.is_phdy_member_or_above() AND is_published = true));
DROP POLICY IF EXISTS "fin_projects_admin" ON public.finance_projects;
CREATE POLICY "fin_projects_admin" ON public.finance_projects FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

-- Confidential tables: Finance Officer & Finance Admin ONLY (General Members blocked)
DROP POLICY IF EXISTS "fin_donors_staff" ON public.donors;
CREATE POLICY "fin_donors_staff" ON public.donors FOR ALL TO authenticated USING (public.is_finance_officer_or_admin()) WITH CHECK (public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "fin_banks_staff_read" ON public.bank_accounts;
CREATE POLICY "fin_banks_staff_read" ON public.bank_accounts FOR SELECT TO authenticated USING (public.is_finance_officer_or_admin());
DROP POLICY IF EXISTS "fin_banks_admin_write" ON public.bank_accounts;
CREATE POLICY "fin_banks_admin_write" ON public.bank_accounts FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_budgets_read" ON public.budgets;
CREATE POLICY "fin_budgets_read" ON public.budgets FOR SELECT TO authenticated
USING (public.is_finance_officer_or_admin() OR (public.is_phdy_member_or_above() AND status IN ('approved', 'active', 'closed')));
DROP POLICY IF EXISTS "fin_budgets_admin" ON public.budgets;
CREATE POLICY "fin_budgets_admin" ON public.budgets FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_budget_items_read" ON public.budget_items;
CREATE POLICY "fin_budget_items_read" ON public.budget_items FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());
DROP POLICY IF EXISTS "fin_budget_items_admin" ON public.budget_items;
CREATE POLICY "fin_budget_items_admin" ON public.budget_items FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_alloc_read" ON public.fund_allocations;
CREATE POLICY "fin_alloc_read" ON public.fund_allocations FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());
DROP POLICY IF EXISTS "fin_alloc_admin" ON public.fund_allocations;
CREATE POLICY "fin_alloc_admin" ON public.fund_allocations FOR ALL TO authenticated USING (public.is_finance_admin()) WITH CHECK (public.is_finance_admin());

DROP POLICY IF EXISTS "fin_je_read" ON public.journal_entries;
CREATE POLICY "fin_je_read" ON public.journal_entries FOR SELECT TO authenticated USING (public.is_finance_officer_or_admin());
DROP POLICY IF EXISTS "fin_jl_read" ON public.journal_lines;
CREATE POLICY "fin_jl_read" ON public.journal_lines FOR SELECT TO authenticated USING (public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "fin_transfers_read" ON public.fund_transfers;
CREATE POLICY "fin_transfers_read" ON public.fund_transfers FOR SELECT TO authenticated
USING (public.is_finance_officer_or_admin() OR (public.is_phdy_member_or_above() AND status = 'posted'));
DROP POLICY IF EXISTS "fin_transfers_write" ON public.fund_transfers;
CREATE POLICY "fin_transfers_write" ON public.fund_transfers FOR INSERT TO authenticated WITH CHECK (public.is_finance_officer_or_admin());
DROP POLICY IF EXISTS "fin_transfers_update" ON public.fund_transfers;
CREATE POLICY "fin_transfers_update" ON public.fund_transfers FOR UPDATE TO authenticated
USING (public.is_finance_officer_or_admin() AND status IN ('draft', 'submitted'))
WITH CHECK (public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "fin_income_read" ON public.income_transactions;
CREATE POLICY "fin_income_read" ON public.income_transactions FOR SELECT TO authenticated
USING (
    public.is_finance_officer_or_admin()
    OR (public.is_phdy_member_or_above() AND approval_status = 'posted' AND is_published = true)
    OR (member_id IN (SELECT id FROM public.members WHERE user_id = auth.uid()))
);
DROP POLICY IF EXISTS "fin_income_insert" ON public.income_transactions;
CREATE POLICY "fin_income_insert" ON public.income_transactions FOR INSERT TO authenticated WITH CHECK (public.is_finance_officer_or_admin());
DROP POLICY IF EXISTS "fin_income_update" ON public.income_transactions;
CREATE POLICY "fin_income_update" ON public.income_transactions FOR UPDATE TO authenticated
USING (public.is_finance_officer_or_admin())
WITH CHECK (public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "fin_receipts_read" ON public.income_receipts;
CREATE POLICY "fin_receipts_read" ON public.income_receipts FOR SELECT TO authenticated USING (public.is_phdy_member_or_above());
DROP POLICY IF EXISTS "fin_receipts_insert" ON public.income_receipts;
CREATE POLICY "fin_receipts_insert" ON public.income_receipts FOR INSERT TO authenticated WITH CHECK (public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "fin_expense_read" ON public.expense_transactions;
CREATE POLICY "fin_expense_read" ON public.expense_transactions FOR SELECT TO authenticated
USING (
    public.is_finance_officer_or_admin()
    OR (public.is_phdy_member_or_above() AND status = 'paid' AND is_published = true)
);
DROP POLICY IF EXISTS "fin_expense_insert" ON public.expense_transactions;
CREATE POLICY "fin_expense_insert" ON public.expense_transactions FOR INSERT TO authenticated WITH CHECK (public.is_finance_officer_or_admin());
DROP POLICY IF EXISTS "fin_expense_update" ON public.expense_transactions;
CREATE POLICY "fin_expense_update" ON public.expense_transactions FOR UPDATE TO authenticated
USING (public.is_finance_officer_or_admin())
WITH CHECK (public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "fin_attach_read" ON public.finance_attachments;
CREATE POLICY "fin_attach_read" ON public.finance_attachments FOR SELECT TO authenticated
USING (
    public.is_finance_officer_or_admin()
    OR (public.is_phdy_member_or_above() AND is_published = true AND is_confidential = false)
);
DROP POLICY IF EXISTS "fin_attach_write" ON public.finance_attachments;
CREATE POLICY "fin_attach_write" ON public.finance_attachments FOR ALL TO authenticated
USING (public.is_finance_officer_or_admin()) WITH CHECK (public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "fin_approvals_read" ON public.finance_approvals;
CREATE POLICY "fin_approvals_read" ON public.finance_approvals FOR SELECT TO authenticated USING (public.is_finance_officer_or_admin());
DROP POLICY IF EXISTS "fin_approvals_insert" ON public.finance_approvals;
CREATE POLICY "fin_approvals_insert" ON public.finance_approvals FOR INSERT TO authenticated WITH CHECK (public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "fin_recon_staff" ON public.bank_reconciliations;
CREATE POLICY "fin_recon_staff" ON public.bank_reconciliations FOR ALL TO authenticated
USING (public.is_finance_officer_or_admin()) WITH CHECK (public.is_finance_officer_or_admin());

DROP POLICY IF EXISTS "fin_audit_admin_read" ON public.finance_audit_logs;
CREATE POLICY "fin_audit_admin_read" ON public.finance_audit_logs FOR SELECT TO authenticated USING (public.is_finance_admin());

-- ==============================================================================
-- MIGRATION 005: SEED MASTERS & SAFE FORWARD BACKFILL
-- ==============================================================================

-- 1. Permissions
INSERT INTO public.finance_permissions (code, module, description) VALUES
    ('dashboard.view', 'Dashboard', 'View financial dashboard metrics'),
    ('funds.manage', 'Funds', 'Create funds, allocate budgets, and manage fund sources'),
    ('funds.transfer', 'Funds', 'Initiate or approve inter-fund transfers'),
    ('income.create', 'Income', 'Record donations and member contributions'),
    ('income.approve', 'Approvals', 'Approve and post income transactions'),
    ('expense.create', 'Expenditure', 'Draft and submit expenditure requests'),
    ('expense.approve', 'Approvals', 'Approve, return, or reject expenditure requests'),
    ('expense.pay', 'Expenditure', 'Record payment and post paid expenditure'),
    ('ledger.view', 'Ledger', 'Inspect double-entry journal entries and trial balance'),
    ('ledger.reverse', 'Ledger', 'Post authorized reversal entries'),
    ('bank.reconcile', 'Reconciliation', 'Upload statements and match bank records'),
    ('reports.export', 'Reports', 'Generate PDF and Excel financial statements'),
    ('audit.view', 'Audit Trail', 'Read immutable financial audit history'),
    ('settings.manage', 'Settings', 'Configure financial years, categories, approval limits, and roles')
ON CONFLICT (code) DO NOTHING;

-- 2. Default Finance Settings (Voluntary contribution default, Apr-Mar Indian FY)
INSERT INTO public.finance_settings (
    organization_name, financial_year_start_month, active_financial_year,
    receipt_prefix, expense_prefix, contribution_policy, default_monthly_contribution,
    contribution_frequency, second_approver_threshold, enable_dual_approver
)
SELECT
    'Pedda Harivanam Development Youth (PHDY)', 4, '2026-27',
    'PHDY/INC', 'PHDY/EXP', 'voluntary', 0,
    'monthly', 10000, true
WHERE NOT EXISTS (SELECT 1 FROM public.finance_settings);

-- 3. Default Approval Limits
INSERT INTO public.finance_approval_limits (entity_type, min_amount, max_amount, requires_second_approver, approver_role, second_approver_role)
SELECT 'expense', 0, 9999.99, false, 'finance_admin', NULL
WHERE NOT EXISTS (SELECT 1 FROM public.finance_approval_limits WHERE entity_type = 'expense' AND min_amount = 0);

INSERT INTO public.finance_approval_limits (entity_type, min_amount, max_amount, requires_second_approver, approver_role, second_approver_role)
SELECT 'expense', 10000, NULL, true, 'finance_admin', 'finance_admin'
WHERE NOT EXISTS (SELECT 1 FROM public.finance_approval_limits WHERE entity_type = 'expense' AND min_amount = 10000);

-- 4. Chart of Accounts
INSERT INTO public.chart_of_accounts (account_code, account_name, account_type, sub_type, is_cash_or_bank) VALUES
    ('1000', 'Cash in Hand', 'asset', 'cash', true),
    ('1010', 'PHDY Primary Bank Account', 'asset', 'bank', true),
    ('2000', 'Accounts Payable / Reimbursements', 'liability', 'current_liability', false),
    ('3000', 'General Corpus & Accumulated Fund', 'equity', 'corpus', false),
    ('4000', 'General Income & Member Contributions', 'income', 'contributions', false),
    ('4010', 'Membership Fees', 'income', 'fees', false),
    ('4020', 'Individual & Community Donations', 'income', 'donations', false),
    ('4030', 'CSR & Institutional Grants', 'income', 'grants', false),
    ('4040', 'Government Grants', 'income', 'grants', false),
    ('4050', 'Fundraising & Event Collections', 'income', 'events', false),
    ('5000', 'Village Development Expenditure', 'expense', 'program', false),
    ('5010', 'Drinking Water Initiatives', 'expense', 'program', false),
    ('5020', 'Education Support Expenditure', 'expense', 'program', false),
    ('5030', 'Health Activities Expenditure', 'expense', 'program', false),
    ('5040', 'Environmental Activities Expenditure', 'expense', 'program', false),
    ('5050', 'Youth, Sports & Cultural Activities', 'expense', 'program', false),
    ('5060', 'Events & Public Meetings', 'expense', 'program', false),
    ('5070', 'Transportation & Logistics', 'expense', 'operations', false),
    ('5080', 'Office Administration', 'expense', 'operations', false),
    ('5090', 'Website & Technology', 'expense', 'operations', false),
    ('5100', 'Emergency & Relief Assistance', 'expense', 'welfare', false)
ON CONFLICT (account_code) DO NOTHING;

-- 5. Fund Sources & 8 Standard Fund Categories
INSERT INTO public.fund_sources (name, source_type, description) VALUES
    ('PHDY Members', 'internal', 'Internal youth group member contributions and fees'),
    ('Individual Donors', 'individual', 'Voluntary donations from villagers and well-wishers'),
    ('CSR Partners', 'csr', 'Corporate Social Responsibility partner contributions'),
    ('Government Schemes', 'government', 'State and central development grants'),
    ('Fundraising Campaigns', 'campaign', 'Targeted community fundraising campaigns'),
    ('Community Events', 'event', 'Collections during village festivals and meetings'),
    ('Other Sources', 'other', 'Miscellaneous approved inflows')
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.funds (fund_code, name, fund_type, description, source_id, is_restricted, purpose, linked_account_id)
VALUES
    ('FND-001', 'Membership Fees', 'Membership Fees', 'Annual and onboarding fees collected from PHDY members', (SELECT id FROM public.fund_sources WHERE source_type = 'internal' LIMIT 1), false, 'General membership administration and ID issuance', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4010')),
    ('FND-002', 'Member Contributions', 'Member Contributions', 'Voluntary monthly and ongoing contributions by PHDY members', (SELECT id FROM public.fund_sources WHERE source_type = 'internal' LIMIT 1), false, 'Village development and youth welfare initiatives', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4000')),
    ('FND-003', 'Individual Donations', 'Individual Donations', 'Unrestricted community and well-wisher donations', (SELECT id FROM public.fund_sources WHERE source_type = 'individual' LIMIT 1), false, 'Community welfare and village development support', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4020')),
    ('FND-004', 'CSR Donations', 'CSR Donations', 'Restricted corporate social responsibility project funds', (SELECT id FROM public.fund_sources WHERE source_type = 'csr' LIMIT 1), true, 'Designated CSR infrastructure, education, and water projects only', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4030')),
    ('FND-005', 'Government Grants', 'Government Grants', 'Restricted government development grants and subsidies', (SELECT id FROM public.fund_sources WHERE source_type = 'government' LIMIT 1), true, 'Strict utilization according to government sanction orders', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4040')),
    ('FND-006', 'Fundraising Campaigns', 'Fundraising Campaigns', 'Campaign-specific village public drives', (SELECT id FROM public.fund_sources WHERE source_type = 'campaign' LIMIT 1), true, 'Targeted campaign purpose specified at launch', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4050')),
    ('FND-007', 'Event Collections', 'Event Collections', 'Festival, Grama Sabha, and sports event collections', (SELECT id FROM public.fund_sources WHERE source_type = 'event' LIMIT 1), false, 'Community events and cultural support', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4050')),
    ('FND-008', 'Other Income', 'Other Income', 'Bank interest, refunds, and miscellaneous receipts', (SELECT id FROM public.fund_sources WHERE source_type = 'other' LIMIT 1), false, 'General PHDY treasury operations', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4000'))
ON CONFLICT (fund_code) DO NOTHING;

-- 6. Income & Expense Categories
INSERT INTO public.income_categories (name, code, linked_account_id, is_system) VALUES
    ('Monthly Member Contribution', 'INC-MEM-CONT', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4000'), true),
    ('Membership Registration Fee', 'INC-MEM-FEE', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4010'), true),
    ('Individual Donation', 'INC-IND-DON', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4020'), true),
    ('CSR Grant', 'INC-CSR', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4030'), true),
    ('Government Grant', 'INC-GOV', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4040'), true),
    ('Fundraising & Event Collection', 'INC-EVENT', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4050'), true),
    ('Other Income', 'INC-OTHER', (SELECT id FROM public.chart_of_accounts WHERE account_code = '4000'), true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.expense_categories (name, code, linked_account_id, is_system) VALUES
    ('Village Development', 'EXP-VIL-DEV', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5000'), true),
    ('Drinking Water', 'EXP-WATER', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5010'), true),
    ('Education Support', 'EXP-EDU', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5020'), true),
    ('Health Activities', 'EXP-HEALTH', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5030'), true),
    ('Environmental Activities', 'EXP-ENV', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5040'), true),
    ('Youth Development', 'EXP-YOUTH', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5050'), true),
    ('Sports and Cultural Activities', 'EXP-SPORTS', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5050'), true),
    ('Events', 'EXP-EVENTS', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5060'), true),
    ('Transportation', 'EXP-TRANS', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5070'), true),
    ('Office Administration', 'EXP-OFFICE', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5080'), true),
    ('Website and Technology', 'EXP-TECH', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5090'), true),
    ('Emergency Assistance', 'EXP-EMERG', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5100'), true),
    ('Other Expenses', 'EXP-OTHER', (SELECT id FROM public.chart_of_accounts WHERE account_code = '5000'), true)
ON CONFLICT (code) DO NOTHING;

-- 7. Seed Default Bank & Cash Accounts
INSERT INTO public.bank_accounts (account_label, bank_name, account_number_masked, account_type, linked_gl_account_id, opening_balance)
VALUES
    ('PHDY Main Savings Bank', 'State Bank of India (Adoni / Pedda Harivanam)', 'XXXXXX4821', 'savings', (SELECT id FROM public.chart_of_accounts WHERE account_code = '1010'), 0),
    ('PHDY Petty Cash Box', 'PHDY Office Cash Register', 'CASH-01', 'petty_cash', (SELECT id FROM public.chart_of_accounts WHERE account_code = '1000'), 0)
ON CONFLICT (account_label) DO NOTHING;

-- 8. Seed Existing Development Projects (from WORKS_DATA)
INSERT INTO public.finance_projects (project_code, legacy_work_id, name, description, objectives, approved_budget, funding_fund_id, status)
VALUES
    ('PRJ-001', 1, 'Grama Sabha & Financial Accountability', 'Conducting Grama Sabha and reviewing village panchayat financial statements.', 'Ensure transparent village governance and resident participation.', 5000, (SELECT id FROM public.funds WHERE fund_code = 'FND-002'), 'completed'),
    ('PRJ-002', 2, 'RTI Act Panchayat Transparency Drive', 'Accountability initiative to obtain and publish Gram Panchayat financial expenditure via RTI.', 'Publish verified public expenditure vouchers for Pedda Harivanam.', 5000, (SELECT id FROM public.funds WHERE fund_code = 'FND-002'), 'completed'),
    ('PRJ-003', 3, 'Village Road Repair Advocacy (Vakrauni Kuni)', 'Road repair complaint and follow-up from village entrance to Vakrauni Kuni.', 'Improve village road access and safety.', 15000, (SELECT id FROM public.funds WHERE fund_code = 'FND-002'), 'active'),
    ('PRJ-004', 4, 'Drinking Water & Community Borewell Care', 'Clean drinking water access, sanitation maintenance, and youth welfare support.', 'Provide clean and reliable drinking water facilities.', 25000, (SELECT id FROM public.funds WHERE fund_code = 'FND-002'), 'active')
ON CONFLICT (project_code) DO NOTHING;

-- 9. Backfill missing profiles & auto-assign portal + designated admins as finance_admin
INSERT INTO public.profiles (id, full_name, email, is_admin, status)
SELECT
    u.id,
    COALESCE(
        NULLIF(BTRIM(u.raw_user_meta_data ->> 'full_name'), ''),
        NULLIF(BTRIM(u.raw_user_meta_data ->> 'name'), ''),
        NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
        'PHDY Member'
    ),
    COALESCE(u.email, ''),
    LOWER(COALESCE(u.email, '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org'),
    'active'
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE p.id IS NULL
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles
SET is_admin = true, status = 'active', updated_at = NOW()
WHERE LOWER(COALESCE(email, '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org')
  AND (is_admin IS DISTINCT FROM true OR status IS DISTINCT FROM 'active');

INSERT INTO public.finance_user_roles (user_id, role, is_active)
SELECT id, 'finance_admin', true
FROM public.profiles
WHERE (is_admin = true OR LOWER(COALESCE(email, '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org'))
  AND status = 'active'
ON CONFLICT (user_id) DO UPDATE
SET role = 'finance_admin', is_active = true, updated_at = NOW();

-- 10. Non-destructive forward backfill from existing phdy_fund_transactions -> normalized tables
DO $$
DECLARE
    v_row RECORD;
    v_default_fund_id UUID;
    v_inc_cat_id UUID;
    v_exp_cat_id UUID;
    v_cash_acct_id UUID;
    v_bank_acct_id UUID;
    v_inc_acct_id UUID;
    v_exp_acct_id UUID;
    v_new_id UUID;
    v_je_id UUID;
    v_receipt_no TEXT;
    v_exp_no TEXT;
    v_je_no TEXT;
    v_tx_date DATE;
    v_fy TEXT;
    v_member_id UUID;
BEGIN
    SELECT id INTO v_default_fund_id FROM public.funds WHERE fund_code = 'FND-002' LIMIT 1;
    SELECT id INTO v_inc_cat_id FROM public.income_categories WHERE code = 'INC-MEM-CONT' LIMIT 1;
    SELECT id INTO v_exp_cat_id FROM public.expense_categories WHERE code = 'EXP-VIL-DEV' LIMIT 1;
    SELECT id INTO v_cash_acct_id FROM public.chart_of_accounts WHERE account_code = '1000' LIMIT 1;
    SELECT id INTO v_bank_acct_id FROM public.chart_of_accounts WHERE account_code = '1010' LIMIT 1;
    SELECT id INTO v_inc_acct_id FROM public.chart_of_accounts WHERE account_code = '4000' LIMIT 1;
    SELECT id INTO v_exp_acct_id FROM public.chart_of_accounts WHERE account_code = '5000' LIMIT 1;

    IF to_regclass('public.phdy_fund_transactions') IS NULL THEN
        RETURN;
    END IF;

    -- Backfill Credit rows with amount > 0 first so fund balances exist before Debits
    FOR v_row IN
        SELECT * FROM public.phdy_fund_transactions
        WHERE LOWER(COALESCE(type::TEXT, 'credit')) IN ('credit', 'income')
          AND COALESCE(amount, 0) > 0
        ORDER BY created_at ASC
    LOOP
        IF EXISTS (SELECT 1 FROM public.income_transactions WHERE legacy_tx_id = v_row.id::TEXT) THEN
            CONTINUE;
        END IF;

        v_tx_date := CASE
            WHEN v_row.transaction_date::TEXT ~ '^\d{4}-\d{2}-\d{2}$' THEN (v_row.transaction_date::TEXT)::DATE
            ELSE COALESCE(v_row.created_at::DATE, CURRENT_DATE)
        END;
        v_fy := CASE
            WHEN v_row.transaction_date::TEXT ~ '^\d{4}-\d{2}-\d{2}$' THEN public.finance_fy_for_date(v_tx_date)
            ELSE COALESCE(NULLIF(TRIM(v_row.financial_year::TEXT), ''), public.finance_fy_for_date(v_tx_date))
        END;
        v_receipt_no := public.finance_next_number('income', v_fy);

        SELECT id INTO v_member_id FROM public.members WHERE LOWER(TRIM(full_name)) = LOWER(TRIM(COALESCE(v_row.contributor_or_payee::TEXT, ''))) LIMIT 1;

        INSERT INTO public.income_transactions (
            receipt_number, transaction_date, financial_year, fund_id, income_category_id,
            member_id, payer_display_name, contribution_month, is_member_contribution,
            amount, payment_mode, purpose, description, approval_status, is_published, legacy_tx_id
        ) VALUES (
            v_receipt_no, v_tx_date, v_fy, v_default_fund_id, v_inc_cat_id,
            v_member_id, COALESCE(NULLIF(TRIM(v_row.contributor_or_payee::TEXT), ''), 'PHDY Member'),
            CASE WHEN v_row.transaction_date::TEXT !~ '^\d{4}-\d{2}-\d{2}$' THEN v_row.transaction_date::TEXT ELSE NULL END,
            true,
            v_row.amount,
            CASE WHEN v_row.payment_mode::TEXT IN ('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other') THEN v_row.payment_mode::TEXT ELSE 'UPI' END,
            COALESCE(NULLIF(TRIM(v_row.purpose::TEXT), ''), 'PHDY Member Contribution'),
            v_row.notes::TEXT,
            'posted',
            true,
            v_row.id::TEXT
        )
        RETURNING id INTO v_new_id;

        v_je_no := public.finance_next_number('journal', v_fy);
        INSERT INTO public.journal_entries (entry_number, entry_date, financial_year, source_type, source_id, description, status)
        VALUES (v_je_no, v_tx_date, v_fy, 'income', v_new_id, 'Migrated Income ' || v_receipt_no || ' - ' || COALESCE(v_row.contributor_or_payee::TEXT, 'Member'), 'posted')
        RETURNING id INTO v_je_id;

        INSERT INTO public.journal_lines (journal_entry_id, line_order, account_id, fund_id, line_memo, debit_amount, credit_amount)
        VALUES
            (v_je_id, 1, CASE WHEN v_row.payment_mode::TEXT = 'Cash' THEN v_cash_acct_id ELSE v_bank_acct_id END, v_default_fund_id, 'Migrated receipt', v_row.amount, 0),
            (v_je_id, 2, v_inc_acct_id, v_default_fund_id, COALESCE(v_row.purpose::TEXT, 'Contribution'), 0, v_row.amount);

        UPDATE public.income_transactions SET journal_entry_id = v_je_id WHERE id = v_new_id;
        INSERT INTO public.income_receipts (income_transaction_id, receipt_number) VALUES (v_new_id, v_receipt_no) ON CONFLICT DO NOTHING;
    END LOOP;

    -- Backfill Debit rows
    FOR v_row IN
        SELECT * FROM public.phdy_fund_transactions
        WHERE LOWER(COALESCE(type::TEXT, '')) = 'debit'
          AND COALESCE(amount, 0) > 0
        ORDER BY created_at ASC
    LOOP
        IF EXISTS (SELECT 1 FROM public.expense_transactions WHERE legacy_tx_id = v_row.id::TEXT) THEN
            CONTINUE;
        END IF;

        v_tx_date := CASE
            WHEN v_row.transaction_date::TEXT ~ '^\d{4}-\d{2}-\d{2}$' THEN (v_row.transaction_date::TEXT)::DATE
            ELSE COALESCE(v_row.created_at::DATE, CURRENT_DATE)
        END;
        v_fy := CASE
            WHEN v_row.transaction_date::TEXT ~ '^\d{4}-\d{2}-\d{2}$' THEN public.finance_fy_for_date(v_tx_date)
            ELSE COALESCE(NULLIF(TRIM(v_row.financial_year::TEXT), ''), public.finance_fy_for_date(v_tx_date))
        END;
        v_exp_no := public.finance_next_number('expense', v_fy);

        INSERT INTO public.expense_transactions (
            expense_number, fund_id, expense_category_id, resolution_id, vendor_name,
            purpose, description, amount_requested, amount_paid, expense_date, payment_date,
            financial_year, payment_mode, bill_number, status, is_published, legacy_tx_id
        ) VALUES (
            v_exp_no, v_default_fund_id, v_exp_cat_id,
            CASE WHEN v_row.resolution_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.phdy_resolutions r WHERE r.id::TEXT = v_row.resolution_id::TEXT) THEN v_row.resolution_id::TEXT ELSE NULL END,
            COALESCE(NULLIF(TRIM(v_row.contributor_or_payee::TEXT), ''), 'Vendor'),
            COALESCE(NULLIF(TRIM(v_row.purpose::TEXT), ''), 'PHDY Expenditure'),
            v_row.notes::TEXT, v_row.amount, v_row.amount, v_tx_date, v_tx_date,
            v_fy,
            CASE WHEN v_row.payment_mode::TEXT IN ('Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other') THEN v_row.payment_mode::TEXT ELSE 'UPI' END,
            v_row.voucher_no::TEXT, 'paid', true, v_row.id::TEXT
        )
        RETURNING id INTO v_new_id;

        v_je_no := public.finance_next_number('journal', v_fy);
        INSERT INTO public.journal_entries (entry_number, entry_date, financial_year, source_type, source_id, description, status)
        VALUES (v_je_no, v_tx_date, v_fy, 'expense', v_new_id, 'Migrated Expense ' || v_exp_no || ' - ' || COALESCE(v_row.purpose::TEXT, 'Expenditure'), 'posted')
        RETURNING id INTO v_je_id;

        INSERT INTO public.journal_lines (journal_entry_id, line_order, account_id, fund_id, line_memo, debit_amount, credit_amount)
        VALUES
            (v_je_id, 1, v_exp_acct_id, v_default_fund_id, COALESCE(v_row.purpose::TEXT, 'Expenditure'), v_row.amount, 0),
            (v_je_id, 2, CASE WHEN v_row.payment_mode::TEXT = 'Cash' THEN v_cash_acct_id ELSE v_bank_acct_id END, v_default_fund_id, 'Migrated payment', 0, v_row.amount);

        UPDATE public.expense_transactions SET journal_entry_id = v_je_id WHERE id = v_new_id;
    END LOOP;

    -- One-time idempotent repair: sync financial_year strictly from Date Received / Expense Date / Transfer Date / Journal Date
    PERFORM set_config('phdy.finance_rpc', '1', true);

    UPDATE public.income_transactions
    SET financial_year = public.finance_fy_for_date(transaction_date)
    WHERE (legacy_tx_id IS NULL OR contribution_month IS NULL)
      AND financial_year IS DISTINCT FROM public.finance_fy_for_date(transaction_date);

    UPDATE public.expense_transactions
    SET financial_year = public.finance_fy_for_date(CASE WHEN status = 'paid' AND payment_date IS NOT NULL THEN payment_date ELSE expense_date END)
    WHERE financial_year IS DISTINCT FROM public.finance_fy_for_date(CASE WHEN status = 'paid' AND payment_date IS NOT NULL THEN payment_date ELSE expense_date END);

    UPDATE public.fund_transfers
    SET financial_year = public.finance_fy_for_date(transfer_date)
    WHERE financial_year IS DISTINCT FROM public.finance_fy_for_date(transfer_date);

    UPDATE public.journal_entries
    SET financial_year = public.finance_fy_for_date(entry_date)
    WHERE financial_year IS DISTINCT FROM public.finance_fy_for_date(entry_date);

    -- Clear generic non-UTR placeholder references (Cash, N/A, UPI, -, 0, etc.) so they never block future entries
    UPDATE public.income_transactions
    SET payment_reference = NULL
    WHERE payment_reference IS NOT NULL
      AND public.finance_normalize_payment_ref(payment_reference) IS NULL;

    PERFORM set_config('phdy.finance_rpc', '0', true);
END $$;

-- Enable Realtime on primary finance tables
DO $$
DECLARE
    v_tbl TEXT;
BEGIN
    FOREACH v_tbl IN ARRAY ARRAY[
        'funds', 'fund_transfers', 'income_transactions', 'expense_transactions',
        'finance_approvals', 'journal_entries', 'budgets', 'finance_projects',
        'bank_reconciliations', 'finance_audit_logs', 'finance_settings'
    ]
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
        END IF;
    END LOOP;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Realtime notice: %', SQLERRM;
END $$;

-- Schema grants
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON public.v_fund_balances, public.v_project_financials TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.finance_permissions, public.finance_user_roles, public.finance_approval_limits,
    public.finance_settings, public.chart_of_accounts, public.fund_sources, public.funds,
    public.income_categories, public.expense_categories, public.finance_projects,
    public.donors, public.bank_accounts, public.budgets, public.budget_items,
    public.fund_allocations, public.journal_entries, public.journal_lines,
    public.fund_transfers, public.income_transactions, public.income_receipts,
    public.expense_transactions, public.finance_attachments, public.finance_approvals,
    public.bank_reconciliations, public.finance_audit_logs
TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE
    public.phdy_inc_receipt_seq,
    public.phdy_exp_voucher_seq,
    public.phdy_je_seq,
    public.phdy_transfer_seq
TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
