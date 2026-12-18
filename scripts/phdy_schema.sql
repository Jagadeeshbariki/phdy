-- ==============================================================================
-- PHDY (Pedda Harivanam Development Youth)
-- Production-Ready Supabase SQL Migration
-- Clean 3-Table Architecture: profiles, membership_requests, members
-- ==============================================================================

-- 0. Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ==============================================================================
-- 1. CLEANUP & SEQUENCES
-- ==============================================================================

-- Create sequence for transaction-safe membership numbers (e.g. PHDY-000001)
CREATE SEQUENCE IF NOT EXISTS public.phdy_membership_no_seq START WITH 1 INCREMENT BY 1;

-- ==============================================================================
-- 2. CORE TABLES
-- ==============================================================================

-- 2.1 PROFILES TABLE
-- Stores profile information for every registered website user.
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
    is_admin BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_is_admin ON public.profiles(is_admin);

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS photo_url TEXT,
    ADD COLUMN IF NOT EXISTS phone TEXT,
    ADD COLUMN IF NOT EXISTS date_of_birth DATE,
    ADD COLUMN IF NOT EXISTS qualification TEXT,
    ADD COLUMN IF NOT EXISTS reason_to_join TEXT;

-- 2.2 MEMBERSHIP REQUESTS TABLE
-- Stores applications from users seeking official PHDY membership.
CREATE TABLE IF NOT EXISTS public.membership_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
    photo_url TEXT,
    date_of_birth DATE,
    phone TEXT,
    qualification TEXT,
    reason_to_join TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    admin_remarks TEXT
);

CREATE INDEX IF NOT EXISTS idx_membership_requests_user ON public.membership_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_membership_requests_status ON public.membership_requests(status);

ALTER TABLE public.membership_requests
    ADD COLUMN IF NOT EXISTS email TEXT;

-- 2.3 MEMBERS TABLE
-- Stores ONLY officially approved PHDY members.
CREATE TABLE IF NOT EXISTS public.members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
    membership_number TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    photo_url TEXT,
    date_of_birth DATE,
    phone TEXT,
    qualification TEXT,
    reason_to_join TEXT,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_members_user ON public.members(user_id);
CREATE INDEX IF NOT EXISTS idx_members_number ON public.members(membership_number);
CREATE INDEX IF NOT EXISTS idx_members_status ON public.members(status);

-- ==============================================================================
-- 3. AUTOMATIC TIMESTAMPS & PROFILE CREATION TRIGGERS
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_members_updated_at ON public.members;
CREATE TRIGGER trg_members_updated_at
BEFORE UPDATE ON public.members
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Automatically create profile row when user registers via Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO public.profiles (id, full_name, email, is_admin, status)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
        NEW.email,
        false,
        'active'
    )
    ON CONFLICT (id) DO UPDATE
    SET 
        full_name = EXCLUDED.full_name,
        email = EXCLUDED.email,
        updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Backfill profiles for any pre-existing auth.users missing a public.profiles row
INSERT INTO public.profiles (id, full_name, email, is_admin, status)
SELECT
    u.id,
    COALESCE(
        NULLIF(BTRIM(u.raw_user_meta_data->>'full_name'), ''),
        NULLIF(BTRIM(u.raw_user_meta_data->>'name'), ''),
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

-- ==============================================================================
-- 4. HELPER SECURITY FUNCTIONS
-- ==============================================================================

-- Fast helper function to check if caller is an Administrator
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

-- ==============================================================================
-- 5. ATOMIC RPC TRANSACTIONS (APPROVAL & REJECTION)
-- ==============================================================================

-- 5.1 APPROVE MEMBERSHIP REQUEST
CREATE OR REPLACE FUNCTION public.approve_membership_request(request_id UUID)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_admin_id UUID;
    v_request RECORD;
    v_profile RECORD;
    v_member_number TEXT;
    v_member_id UUID;
BEGIN
    -- 1. Verify caller is authenticated
    v_admin_id := auth.uid();
    IF v_admin_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    -- 2. Verify caller is an Administrator
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Permission denied: Only administrators can approve membership applications.';
    END IF;

    -- 3. Lock & retrieve pending membership request
    SELECT * INTO v_request
    FROM public.membership_requests
    WHERE id = request_id
    FOR UPDATE;

    IF v_request IS NULL THEN
        RAISE EXCEPTION 'Membership request with ID % not found.', request_id;
    END IF;

    IF v_request.status != 'pending' THEN
        RAISE EXCEPTION 'Request is already processed (current status: %).', v_request.status;
    END IF;

    -- 4. Retrieve applicant profile
    SELECT * INTO v_profile
    FROM public.profiles
    WHERE id = v_request.user_id;

    IF v_profile IS NULL THEN
        RAISE EXCEPTION 'Applicant user profile not found.';
    END IF;

    -- 5. Generate collision-proof membership number (e.g. PHDY-000001)
    v_member_number := 'PHDY-' || LPAD(nextval('public.phdy_membership_no_seq')::TEXT, 6, '0');

    -- 6. Insert atomic official member record
    INSERT INTO public.members (
        user_id,
        membership_number,
        full_name,
        photo_url,
        date_of_birth,
        phone,
        qualification,
        reason_to_join,
        joined_at,
        approved_at,
        approved_by,
        status
    ) VALUES (
        v_request.user_id,
        v_member_number,
        v_profile.full_name,
        v_request.photo_url,
        v_request.date_of_birth,
        v_request.phone,
        v_request.qualification,
        v_request.reason_to_join,
        NOW(),
        NOW(),
        v_admin_id,
        'active'
    )
    RETURNING id INTO v_member_id;

    -- 7. Update membership request status to approved
    UPDATE public.membership_requests
    SET 
        status = 'approved',
        reviewed_at = NOW(),
        reviewed_by = v_admin_id
    WHERE id = request_id;

    -- 8. Return comprehensive payload for frontend & notifications
    RETURN jsonb_build_object(
        'success', true,
        'message', 'Membership approved successfully.',
        'membership_number', v_member_number,
        'member_id', v_member_id,
        'user_id', v_request.user_id,
        'applicant_name', v_profile.full_name,
        'applicant_email', v_profile.email,
        'approved_at', NOW()
    );
END;
$$;

-- 5.2 REJECT MEMBERSHIP REQUEST
CREATE OR REPLACE FUNCTION public.reject_membership_request(request_id UUID, remarks TEXT DEFAULT NULL)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_admin_id UUID;
    v_request RECORD;
BEGIN
    v_admin_id := auth.uid();
    IF v_admin_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Permission denied: Only administrators can reject membership applications.';
    END IF;

    SELECT * INTO v_request
    FROM public.membership_requests
    WHERE id = request_id
    FOR UPDATE;

    IF v_request IS NULL THEN
        RAISE EXCEPTION 'Membership request not found.';
    END IF;

    UPDATE public.membership_requests
    SET 
        status = 'rejected',
        reviewed_at = NOW(),
        reviewed_by = v_admin_id,
        admin_remarks = remarks
    WHERE id = request_id;

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Membership application marked as rejected.',
        'request_id', request_id
    );
END;
$$;

-- 5.3 ADMIN DELETE USER (Deletes from members, membership_requests, profiles, and auth.users)
CREATE OR REPLACE FUNCTION public.admin_delete_user(target_user_id UUID DEFAULT NULL, target_email TEXT DEFAULT NULL)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_caller_id UUID;
    v_caller_email TEXT;
    v_is_allowed BOOLEAN := FALSE;
    v_resolved_uid UUID;
    v_clean_email TEXT;
BEGIN
    v_caller_id := auth.uid();
    v_caller_email := LOWER(COALESCE(auth.jwt() ->> 'email', ''));
    v_clean_email := LOWER(TRIM(COALESCE(target_email, '')));

    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    v_is_allowed := public.is_admin() OR v_caller_email IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org');
    IF NOT v_is_allowed THEN
        RAISE EXCEPTION 'Permission denied: Only administrators can delete users.';
    END IF;

    v_resolved_uid := target_user_id;
    IF v_resolved_uid IS NULL AND v_clean_email <> '' THEN
        SELECT id INTO v_resolved_uid
        FROM public.profiles
        WHERE LOWER(email) = v_clean_email
        LIMIT 1;
    END IF;

    IF v_resolved_uid IS NULL AND v_clean_email <> '' THEN
        SELECT id INTO v_resolved_uid
        FROM auth.users
        WHERE LOWER(email) = v_clean_email
        LIMIT 1;
    END IF;

    IF v_resolved_uid IS NOT NULL AND v_resolved_uid = v_caller_id THEN
        RAISE EXCEPTION 'Administrators cannot delete their own account.';
    END IF;

    IF v_clean_email <> '' AND v_clean_email = v_caller_email THEN
        RAISE EXCEPTION 'Administrators cannot delete their own account.';
    END IF;

    IF v_resolved_uid IS NOT NULL THEN
        DELETE FROM public.members WHERE user_id = v_resolved_uid;
        DELETE FROM public.membership_requests WHERE user_id = v_resolved_uid;
        DELETE FROM public.profiles WHERE id = v_resolved_uid;
    END IF;

    IF v_clean_email <> '' THEN
        DELETE FROM public.membership_requests WHERE LOWER(email) = v_clean_email;
        DELETE FROM public.profiles WHERE LOWER(email) = v_clean_email;
    END IF;

    IF v_resolved_uid IS NOT NULL THEN
        DELETE FROM auth.users WHERE id = v_resolved_uid;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'deleted_user_id', v_resolved_uid,
        'deleted_email', v_clean_email
    );
END;
$$;

-- 5.4 SELF-SERVICE USER ACCOUNT UPDATE (Profile, Photo, Member & Request Sync)
CREATE OR REPLACE FUNCTION public.update_my_account_details(
    p_full_name TEXT DEFAULT NULL,
    p_photo_url TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_date_of_birth DATE DEFAULT NULL,
    p_qualification TEXT DEFAULT NULL,
    p_reason_to_join TEXT DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID;
    v_clean_name TEXT;
    v_clean_photo TEXT;
    v_clean_phone TEXT;
    v_clean_qual TEXT;
    v_clean_reason TEXT;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    v_clean_name := NULLIF(BTRIM(COALESCE(p_full_name, '')), '');
    v_clean_photo := NULLIF(BTRIM(COALESCE(p_photo_url, '')), '');
    v_clean_phone := NULLIF(BTRIM(COALESCE(p_phone, '')), '');
    v_clean_qual := NULLIF(BTRIM(COALESCE(p_qualification, '')), '');
    v_clean_reason := NULLIF(BTRIM(COALESCE(p_reason_to_join, '')), '');

    UPDATE public.profiles
    SET
        full_name = COALESCE(v_clean_name, full_name),
        photo_url = CASE WHEN p_photo_url IS NOT NULL THEN v_clean_photo ELSE photo_url END,
        phone = CASE WHEN p_phone IS NOT NULL THEN v_clean_phone ELSE phone END,
        date_of_birth = CASE WHEN p_date_of_birth IS NOT NULL THEN p_date_of_birth ELSE date_of_birth END,
        qualification = CASE WHEN p_qualification IS NOT NULL THEN v_clean_qual ELSE qualification END,
        reason_to_join = CASE WHEN p_reason_to_join IS NOT NULL THEN v_clean_reason ELSE reason_to_join END,
        updated_at = NOW()
    WHERE id = v_uid;

    UPDATE public.members
    SET
        full_name = COALESCE(v_clean_name, full_name),
        photo_url = CASE WHEN p_photo_url IS NOT NULL THEN v_clean_photo ELSE photo_url END,
        phone = CASE WHEN p_phone IS NOT NULL THEN v_clean_phone ELSE phone END,
        date_of_birth = CASE WHEN p_date_of_birth IS NOT NULL THEN p_date_of_birth ELSE date_of_birth END,
        qualification = CASE WHEN p_qualification IS NOT NULL THEN v_clean_qual ELSE qualification END,
        reason_to_join = CASE WHEN p_reason_to_join IS NOT NULL THEN v_clean_reason ELSE reason_to_join END,
        updated_at = NOW()
    WHERE user_id = v_uid;

    UPDATE public.membership_requests
    SET
        photo_url = CASE WHEN p_photo_url IS NOT NULL THEN v_clean_photo ELSE photo_url END,
        phone = CASE WHEN p_phone IS NOT NULL THEN v_clean_phone ELSE phone END,
        date_of_birth = CASE WHEN p_date_of_birth IS NOT NULL THEN p_date_of_birth ELSE date_of_birth END,
        qualification = CASE WHEN p_qualification IS NOT NULL THEN v_clean_qual ELSE qualification END,
        reason_to_join = CASE WHEN p_reason_to_join IS NOT NULL THEN v_clean_reason ELSE reason_to_join END
    WHERE user_id = v_uid;

    RETURN jsonb_build_object(
        'success', true,
        'user_id', v_uid,
        'updated_at', NOW()
    );
END;
$$;

-- 5.5 SUBMIT MEMBERSHIP REQUEST (Auto-ensures profile exists & handles re-apply atomically)
CREATE OR REPLACE FUNCTION public.submit_my_membership_request(
    p_full_name TEXT DEFAULT NULL,
    p_email TEXT DEFAULT NULL,
    p_photo_url TEXT DEFAULT NULL,
    p_date_of_birth DATE DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_qualification TEXT DEFAULT NULL,
    p_reason_to_join TEXT DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = public, auth
LANGUAGE plpgsql
AS $$
DECLARE
    v_uid UUID;
    v_auth_email TEXT;
    v_auth_name TEXT;
    v_resolved_name TEXT;
    v_resolved_email TEXT;
    v_existing_member_status TEXT;
    v_existing_req_status TEXT;
    v_req RECORD;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT
        u.email,
        COALESCE(NULLIF(BTRIM(u.raw_user_meta_data->>'full_name'), ''), NULLIF(BTRIM(u.raw_user_meta_data->>'name'), ''))
    INTO v_auth_email, v_auth_name
    FROM auth.users u
    WHERE u.id = v_uid;

    v_resolved_email := COALESCE(NULLIF(BTRIM(p_email), ''), NULLIF(BTRIM(v_auth_email), ''), '');
    v_resolved_name := COALESCE(
        NULLIF(BTRIM(p_full_name), ''),
        v_auth_name,
        NULLIF(split_part(v_resolved_email, '@', 1), ''),
        'PHDY Member'
    );

    -- Ensure parent row exists in public.profiles so membership_requests_user_id_fkey is always satisfied
    INSERT INTO public.profiles (id, full_name, email, status, is_admin)
    VALUES (v_uid, v_resolved_name, v_resolved_email, 'active', false)
    ON CONFLICT (id) DO UPDATE
    SET
        full_name = CASE
            WHEN LOWER(COALESCE(BTRIM(public.profiles.full_name), '')) IN ('', 'phdy member', 'member', 'applicant', 'registered user')
            THEN EXCLUDED.full_name
            ELSE public.profiles.full_name
        END,
        email = COALESCE(NULLIF(BTRIM(public.profiles.email), ''), EXCLUDED.email),
        updated_at = NOW();

    SELECT status INTO v_existing_member_status
    FROM public.members
    WHERE user_id = v_uid
    LIMIT 1;

    IF LOWER(COALESCE(v_existing_member_status, '')) = 'active' THEN
        RAISE EXCEPTION 'You are already an approved PHDY member.';
    END IF;

    SELECT status INTO v_existing_req_status
    FROM public.membership_requests
    WHERE user_id = v_uid
    LIMIT 1;

    IF LOWER(COALESCE(v_existing_req_status, '')) = 'pending' THEN
        RAISE EXCEPTION 'You already have a membership application under review.';
    END IF;

    INSERT INTO public.membership_requests (
        user_id,
        email,
        photo_url,
        date_of_birth,
        phone,
        qualification,
        reason_to_join,
        status,
        submitted_at,
        reviewed_at,
        reviewed_by,
        admin_remarks
    )
    VALUES (
        v_uid,
        NULLIF(v_resolved_email, ''),
        NULLIF(BTRIM(COALESCE(p_photo_url, '')), ''),
        p_date_of_birth,
        NULLIF(BTRIM(COALESCE(p_phone, '')), ''),
        NULLIF(BTRIM(COALESCE(p_qualification, '')), ''),
        NULLIF(BTRIM(COALESCE(p_reason_to_join, '')), ''),
        'pending',
        NOW(),
        NULL,
        NULL,
        NULL
    )
    ON CONFLICT (user_id) DO UPDATE
    SET
        email = COALESCE(EXCLUDED.email, public.membership_requests.email),
        photo_url = COALESCE(EXCLUDED.photo_url, public.membership_requests.photo_url),
        date_of_birth = COALESCE(EXCLUDED.date_of_birth, public.membership_requests.date_of_birth),
        phone = EXCLUDED.phone,
        qualification = EXCLUDED.qualification,
        reason_to_join = EXCLUDED.reason_to_join,
        status = 'pending',
        submitted_at = NOW(),
        reviewed_at = NULL,
        reviewed_by = NULL,
        admin_remarks = NULL
    RETURNING * INTO v_req;

    RETURN to_jsonb(v_req);
END;
$$;

-- ==============================================================================
-- 6. ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

-- 6.1 PROFILES RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
ON public.profiles FOR SELECT
TO authenticated, anon
USING (
    auth.uid() = id 
    OR public.is_admin()
    OR status = 'active'
);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own"
ON public.profiles FOR INSERT
TO authenticated
WITH CHECK (
    (auth.uid() = id AND is_admin = false AND status = 'active')
    OR public.is_admin()
);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
ON public.profiles FOR UPDATE
TO authenticated
USING (auth.uid() = id OR public.is_admin())
WITH CHECK (
    (auth.uid() = id AND is_admin = (SELECT is_admin FROM public.profiles WHERE id = auth.uid()))
    OR public.is_admin()
);

DROP POLICY IF EXISTS "profiles_delete_admin" ON public.profiles;
CREATE POLICY "profiles_delete_admin"
ON public.profiles FOR DELETE
TO authenticated
USING (public.is_admin() AND auth.uid() <> id);

-- 6.2 MEMBERSHIP REQUESTS RLS
ALTER TABLE public.membership_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "requests_user_insert_own" ON public.membership_requests;
CREATE POLICY "requests_user_insert_own"
ON public.membership_requests FOR INSERT
TO authenticated
WITH CHECK (
    auth.uid() = user_id 
    AND status = 'pending'
    AND reviewed_at IS NULL
    AND reviewed_by IS NULL
);

DROP POLICY IF EXISTS "requests_select_own_or_admin" ON public.membership_requests;
CREATE POLICY "requests_select_own_or_admin"
ON public.membership_requests FOR SELECT
TO authenticated
USING (
    auth.uid() = user_id 
    OR public.is_admin()
);

DROP POLICY IF EXISTS "requests_user_update_own_pending" ON public.membership_requests;
CREATE POLICY "requests_user_update_own_pending"
ON public.membership_requests FOR UPDATE
TO authenticated
USING ((auth.uid() = user_id AND status IN ('pending', 'rejected')) OR public.is_admin())
WITH CHECK (
    (auth.uid() = user_id AND status = 'pending' AND reviewed_at IS NULL AND reviewed_by IS NULL)
    OR public.is_admin()
);

DROP POLICY IF EXISTS "requests_delete_admin" ON public.membership_requests;
CREATE POLICY "requests_delete_admin"
ON public.membership_requests FOR DELETE
TO authenticated
USING (public.is_admin());

-- 6.3 MEMBERS RLS
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "members_select_active" ON public.members;
CREATE POLICY "members_select_active"
ON public.members FOR SELECT
TO authenticated, anon
USING (
    status = 'active' 
    OR auth.uid() = user_id 
    OR public.is_admin()
);

DROP POLICY IF EXISTS "members_update_own" ON public.members;
CREATE POLICY "members_update_own"
ON public.members FOR UPDATE
TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (
    auth.uid() = user_id
    AND status = (SELECT m.status FROM public.members m WHERE m.user_id = auth.uid())
    AND membership_number = (SELECT m.membership_number FROM public.members m WHERE m.user_id = auth.uid())
);

DROP POLICY IF EXISTS "members_admin_all" ON public.members;
CREATE POLICY "members_admin_all"
ON public.members FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- ==============================================================================
-- 7. PHDY REAL-TIME TREASURY, RESOLUTIONS & ACCOUNTING TABLES
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.phdy_resolutions (
    id VARCHAR(50) PRIMARY KEY,
    title TEXT NOT NULL,
    resolution_date DATE NOT NULL DEFAULT CURRENT_DATE,
    summary TEXT NOT NULL,
    passed_by TEXT DEFAULT 'Executive Committee',
    status VARCHAR(40) DEFAULT 'Approved',
    approved_budget NUMERIC(12, 2),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.phdy_fund_transactions (
    id VARCHAR(50) PRIMARY KEY,
    transaction_date TEXT NOT NULL,
    contributor_or_payee VARCHAR(255) NOT NULL,
    type VARCHAR(10) NOT NULL CHECK (type IN ('Credit', 'Debit')),
    amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
    purpose TEXT NOT NULL,
    category VARCHAR(100) DEFAULT 'General',
    payment_mode VARCHAR(50) DEFAULT 'UPI',
    receipt_voucher_url TEXT,
    voucher_no VARCHAR(80),
    resolution_id VARCHAR(50),
    resolution_title TEXT,
    financial_year VARCHAR(20),
    balance_after NUMERIC(12, 2),
    notes TEXT,
    created_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.phdy_resolutions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "resolutions_select_authenticated" ON public.phdy_resolutions;
CREATE POLICY "resolutions_select_authenticated"
ON public.phdy_resolutions FOR SELECT
TO authenticated, anon
USING (true);

DROP POLICY IF EXISTS "resolutions_admin_all" ON public.phdy_resolutions;
CREATE POLICY "resolutions_admin_all"
ON public.phdy_resolutions FOR ALL
TO authenticated
USING (public.is_admin() OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org'))
WITH CHECK (public.is_admin() OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org'));

ALTER TABLE public.phdy_fund_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "funds_admin_all" ON public.phdy_fund_transactions;
CREATE POLICY "funds_admin_all"
ON public.phdy_fund_transactions FOR ALL
TO authenticated
USING (public.is_admin() OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org'))
WITH CHECK (public.is_admin() OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org'));

-- Enable Supabase Realtime for live accounting & directory sync
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'phdy_fund_transactions'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.phdy_fund_transactions;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'phdy_resolutions'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.phdy_resolutions;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'members'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.members;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Realtime publication notice: %', SQLERRM;
END $$;

-- ==============================================================================
-- 8. STORAGE BUCKET CONFIGURATION (membership-photos & phdy-receipts)
-- ==============================================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('membership-photos', 'membership-photos', true)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO storage.buckets (id, name, public)
VALUES ('member-photos', 'member-photos', true)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO storage.buckets (id, name, public)
VALUES ('phdy-receipts', 'phdy-receipts', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "User can upload own photo" ON storage.objects;
CREATE POLICY "User can upload own photo"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id IN ('membership-photos', 'member-photos')
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
);

DROP POLICY IF EXISTS "User can update own photo" ON storage.objects;
CREATE POLICY "User can update own photo"
ON storage.objects FOR UPDATE
TO authenticated
USING (
    bucket_id IN ('membership-photos', 'member-photos')
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
);

DROP POLICY IF EXISTS "Public can view membership photos" ON storage.objects;
CREATE POLICY "Public can view membership photos"
ON storage.objects FOR SELECT
TO authenticated, anon
USING (bucket_id IN ('membership-photos', 'member-photos'));

DROP POLICY IF EXISTS "Admin upload phdy receipts" ON storage.objects;
CREATE POLICY "Admin upload phdy receipts"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'phdy-receipts' AND public.is_admin());

DROP POLICY IF EXISTS "Admin view phdy receipts" ON storage.objects;
CREATE POLICY "Admin view phdy receipts"
ON storage.objects FOR SELECT
TO authenticated
USING (bucket_id = 'phdy-receipts' AND public.is_admin());

-- ==============================================================================
-- 9. GRANT PRIVILEGES
-- ==============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.membership_requests TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.members TO authenticated;
GRANT ALL ON public.phdy_fund_transactions TO authenticated;
GRANT ALL ON public.phdy_resolutions TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.phdy_membership_no_seq TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, anon;

