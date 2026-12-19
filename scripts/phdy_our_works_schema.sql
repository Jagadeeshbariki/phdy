-- ==============================================================================
-- PHDY (Pedda Harivanam Development Youth)
-- Supabase Schema & Seed for Our Works (`public.our_works`)
-- Safe & Idempotent: Run this script in Supabase Dashboard -> SQL Editor
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Ensure updated_at trigger helper exists
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Ensure admin helper exists (matches phdy_schema.sql)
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
-- 1. OUR WORKS TABLE
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.our_works (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    legacy_work_id BIGINT UNIQUE,
    project_code TEXT UNIQUE,
    title TEXT NOT NULL CHECK (char_length(trim(title)) > 0),
    description TEXT NOT NULL DEFAULT '',
    work_date DATE,
    display_date TEXT NOT NULL DEFAULT '',
    photos JSONB NOT NULL DEFAULT '[]'::jsonb,
    videos JSONB NOT NULL DEFAULT '[]'::jsonb,
    documents JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('planned', 'ongoing', 'completed')),
    is_published BOOLEAN NOT NULL DEFAULT true,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_our_works_work_date ON public.our_works(work_date DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_our_works_is_published ON public.our_works(is_published);
CREATE INDEX IF NOT EXISTS idx_our_works_created_at ON public.our_works(created_at DESC);

DROP TRIGGER IF EXISTS trg_our_works_updated_at ON public.our_works;
CREATE TRIGGER trg_our_works_updated_at
BEFORE UPDATE ON public.our_works
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ==============================================================================
-- 2. ROW LEVEL SECURITY (RLS)
-- ==============================================================================
ALTER TABLE public.our_works ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "our_works_public_read" ON public.our_works;
CREATE POLICY "our_works_public_read"
ON public.our_works FOR SELECT
TO anon, authenticated
USING (
    is_published = true
    OR public.is_admin()
    OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org')
);

DROP POLICY IF EXISTS "our_works_admin_insert" ON public.our_works;
CREATE POLICY "our_works_admin_insert"
ON public.our_works FOR INSERT
TO authenticated
WITH CHECK (
    public.is_admin()
    OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org')
);

DROP POLICY IF EXISTS "our_works_admin_update" ON public.our_works;
CREATE POLICY "our_works_admin_update"
ON public.our_works FOR UPDATE
TO authenticated
USING (
    public.is_admin()
    OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org')
)
WITH CHECK (
    public.is_admin()
    OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org')
);

DROP POLICY IF EXISTS "our_works_admin_delete" ON public.our_works;
CREATE POLICY "our_works_admin_delete"
ON public.our_works FOR DELETE
TO authenticated
USING (
    public.is_admin()
    OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN ('vyomanautjagadeesh@gmail.com', 'admin@phdy.org')
);

-- ==============================================================================
-- 3. GRANTS & REALTIME
-- ==============================================================================
GRANT SELECT ON public.our_works TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.our_works TO authenticated;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'our_works'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.our_works;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Realtime publication notice for our_works: %', SQLERRM;
END $$;

-- ==============================================================================
-- 4. IDEMPOTENT SEED OF EXISTING 12 OUR WORKS RECORDS
-- ==============================================================================
INSERT INTO public.our_works (
    legacy_work_id,
    project_code,
    title,
    description,
    work_date,
    display_date,
    photos,
    videos,
    documents,
    status,
    is_published
)
VALUES
(
    1,
    'PRJ-001',
    'Conducting a Grama Sabha',
    'To discuss our village''s problems and review the panchayat''s financial statement, we have submitted a request letter to the village sarpanch to conduct a Gram Sabha.',
    '2024-09-02',
    '02/09/2024',
    '["https://res.cloudinary.com/dbohmpxko/image/upload/v1730729557/WhatsApp_Image_2024-11-04_at_7.01.15_PM_wtcwif.jpg"]'::jsonb,
    '["gXbjujix5lU"]'::jsonb,
    '[{"name":"Request Letter","url":"https://drive.google.com/file/d/1pnWNNMtWVrqcvySgkNco8eBAv6ICB16u/view"}]'::jsonb,
    'completed',
    true
),
(
    2,
    'PRJ-002',
    'Accountability Initiative: Panchayat Funds',
    'Initiative to promote accountability and good governance in panchayat financial management By RTI Act - 2005',
    '2024-09-09',
    '09/09/2024',
    '["https://res.cloudinary.com/dbohmpxko/image/upload/v1730961033/%E0%B0%AE%E0%B0%BE_%E0%B0%97%E0%B1%8D%E0%B0%B0%E0%B0%BE%E0%B0%AE_%E0%B0%A8%E0%B0%BF%E0%B0%A7%E0%B1%81%E0%B0%B2_%E0%B0%AE%E0%B0%B0%E0%B0%BF%E0%B0%AF%E0%B1%81_%E0%B0%96%E0%B0%B0%E0%B1%8D%E0%B0%9A%E0%B1%81%E0%B0%B2%E0%B0%AA%E0%B1%88_%E0%B0%B5%E0%B0%BF%E0%B0%B5%E0%B0%B0%E0%B0%BE%E0%B0%B2%E0%B1%81_-_RTI_%E0%B0%9A%E0%B0%9F%E0%B1%8D%E0%B0%9F%E0%B0%82_%E0%B0%AA%E0%B1%8D%E0%B0%B0%E0%B0%95%E0%B0%BE%E0%B0%B0%E0%B0%82_-_Google_Docs_page-0001_pilqay.jpg","https://res.cloudinary.com/dbohmpxko/image/upload/v1730961239/WhatsApp_Image_2024-11-07_at_12.03.33_PM_o9kenm.jpg","https://res.cloudinary.com/dbohmpxko/image/upload/v1730976398/WhatsApp_Image_2024-11-07_at_4.15.24_PM_wpmoum.jpg","https://res.cloudinary.com/dbohmpxko/image/upload/v1730976399/WhatsApp_Image_2024-11-07_at_4.15.23_PM_eafxy0.jpg"]'::jsonb,
    '["gXbjujix5lU"]'::jsonb,
    '[{"name":"RTI Application","url":"https://drive.google.com/file/d/1n-4Aso4I2_EY-RnecIV26pxPDhGzwyIO/view?usp=sharing"}]'::jsonb,
    'completed',
    true
),
(
    3,
    'PRJ-003',
    'Road Repair Request: Village Entrance to Vakrauni Kuni',
    'We have filed a complaint on Meekosam website regarding the road problems from our village entrance to Vakrauni Kuni and are awaiting government funding to initiate road repair works',
    '2024-09-26',
    '26/09/2024',
    '["https://res.cloudinary.com/dbohmpxko/image/upload/w_1000,ar_16:9,c_fill,g_auto,e_sharpen/v1730977131/WhatsApp_Image_2024-11-07_at_4.28.17_PM_mvz1bl.jpg"]'::jsonb,
    '[]'::jsonb,
    '[{"name":"R&B Road Complaint","url":"https://drive.google.com/file/d/1tKgyRDx3yKhNK0vzjtzm9EkC6wD7vsSk/view?usp=sharing"}]'::jsonb,
    'completed',
    true
),
(
    4,
    'PRJ-004',
    'Raising Village Concerns at Gram Sabha on October 2',
    'On October 2, our village participated in the Gram Sabha meeting to address pressing local issues. To ensure everyone''s voice was heard, we created a Google Form to collect problems faced by villagers. This initiative enabled us to gather valuable insights and present a unified front for positive change in our community.',
    '2024-10-02',
    '02/10/2024',
    '[]'::jsonb,
    '[]'::jsonb,
    '[{"name":"Request Letter to the Grama Sabha","url":"https://drive.google.com/file/d/1ZFBwEte1igV73u9gy1oodZ8aN7NfoXN2/view?usp=sharing"}]'::jsonb,
    'completed',
    true
),
(
    5,
    'PRJ-005',
    'Empowering Young Minds: Anganwadi Center Assessment and Recommendations',
    'Our assessment of local Anganwadi centers reveals opportunities to strengthen early childhood care and education, ensuring a brighter future for our community''s children.',
    NULL,
    '',
    '[]'::jsonb,
    '["XNRgnWWDFws"]'::jsonb,
    '[]'::jsonb,
    'completed',
    true
),
(
    6,
    'PRJ-006',
    'Supporting Local Education: Mandal Parishad School Initiative',
    'We visited the Mandal Parishad Primary Telugu School in our village to assess its condition. We spoke with the Headmaster (HM) to understand the challenges faced by the school. Unfortunately, the school lacks permission to utilize its funds for essential works. To address some pressing issues, we met with our village Sarpanch, Ramu sir, who kindly agreed to provide a new drinking water connection. Additionally, we took the initiative to paint the school gate at our own expense. Our next step is to meet with the Mandal Education Officer (MEO) to discuss the school''s overall situation and potential solutions.',
    NULL,
    '',
    '["https://res.cloudinary.com/dbohmpxko/image/upload/v1730724846/WhatsApp_Image_2024-11-04_at_6.07.48_PM_gdefc1.jpg","https://res.cloudinary.com/dbohmpxko/image/upload/v1730724858/WhatsApp_Image_2024-11-04_at_6.07.49_PM_a167j7.jpg","https://res.cloudinary.com/dbohmpxko/image/upload/v1730724847/WhatsApp_Image_2024-11-04_at_6.07.47_PM_1_xsax3d.jpg"]'::jsonb,
    '["Fxy1ufl11Uo"]'::jsonb,
    '[{"name":"Bill Of Paint purchased for Gate","url":"https://drive.google.com/file/d/1MW00mfapaT1hcBsgeYOgHS_ag9Ej4n14/view?usp=sharing"}]'::jsonb,
    'completed',
    true
),
(
    7,
    'PRJ-007',
    'Invitation for Village Development: Request to Hon''ble MLA Dr. Partha Saradhi',
    'We respectfully invite Dr. Partha Saradhi, Hon''ble MLA of Adoni, to visit our village and discuss key development projects. Our request focuses on enhancing infrastructure and community growth, and we believe your presence will greatly contribute to our village''s progress.',
    '2024-10-18',
    '18/10/2024',
    '[]'::jsonb,
    '["TtRVU2XCnaE"]'::jsonb,
    '[{"name":"Request Letter to MLA","url":"https://drive.google.com/file/d/1Wg4DnF8s3WOSK5cx0StZmgmor4GwSweK/view?usp=sharing"}]'::jsonb,
    'completed',
    true
),
(
    8,
    'PRJ-008',
    'Exploring PWS Water Filtration in Our Village and Taking action towards solving the issue',
    'We visited the PWS facility in our village to understand their water filtration process. We observed how they filter water through granular beds, ensuring removal of suspended solids. The team checks materials for filter bed construction, considering factors like granulometry, grain shape, friability, and loss to acid. Our discussion with the water treatment specialists and PWS representatives provided valuable insights into their operations. As the panchayt secretory do not done the work on time, we have raised the complaint on the Meekosam website to solve the issue of filter be as soon as possible',
    NULL,
    '',
    '["https://res.cloudinary.com/dbohmpxko/image/upload/WhatsApp_Image_2024-11-04_at_6.06.46_PM_c5h1md.jpg","https://res.cloudinary.com/dbohmpxko/image/upload/v1730724862/WhatsApp_Image_2024-11-04_at_6.07.15_PM_tusmh1.jpg"]'::jsonb,
    '["MJ-tSXXhprg"]'::jsonb,
    '[{"name":"Complait Letter","url":"https://drive.google.com/file/d/1AHLketeG-mFxA6teAH84h_8Hmrup5DoC/view?usp=sharing"}]'::jsonb,
    'completed',
    true
),
(
    9,
    'PRJ-009',
    'Helping To MPP(T) School On the Occation Of Parents-Teachers Meeting',
    'As the Telugu school HM requested our help to make the Parent-Teacher Meeting a success, our group members assisted accordingly and successfully contributed to the meeting''s accomplishment.',
    '2024-12-07',
    '7/12/2024',
    '["https://res.cloudinary.com/dbohmpxko/image/upload/v1734014935/WhatsApp_Image_2024-12-12_at_8.16.23_PM_ngldwq.jpg"]'::jsonb,
    '["zgpSmkYzEUg"]'::jsonb,
    '[]'::jsonb,
    'completed',
    true
),
(
    10,
    'PRJ-010',
    'Donating the Bench to the Pedda Harivanam PHC',
    'When we visited the PHC at our village, we have observed that there is no sitting arrangements, then we have decided to donate a bench to PHC and find donars to get more benches to the PHC',
    '2024-12-24',
    '24/12/2024',
    '["https://res.cloudinary.com/dbohmpxko/image/upload/v1735056730/WhatsApp_Image_2024-12-24_at_9.33.49_PM_l8tw9e.jpg"]'::jsonb,
    '["P6cjW0_nIxs"]'::jsonb,
    '[{"name":"Donating The Bench","url":"https://drive.google.com/file/d/15J4Vg3KB4oYj06FUtCSIs2muQfz0_88N/view?usp=sharing"}]'::jsonb,
    'completed',
    true
),
(
    11,
    'PRJ-011',
    'Initiating The Cleaning Of historical stepwell in Village',
    'We have submitted a complaint to the Panchayat Secretary regarding the cleaning of the historical stepwell in our village. This stepwell holds cultural and practical importance for our community, and its maintenance is essential for preserving heritage and ensuring cleanliness.',
    NULL,
    '',
    '["https://res.cloudinary.com/dbkq5ynn9/image/upload/v1738077575/PHDY/erlgr0fmf6k44kwnsbeu.jpg"]'::jsonb,
    '[]'::jsonb,
    '[{"name":"Request Letter","url":"https://drive.google.com/file/d/1Nsysvmadb0MY9r5obq71YogRUqAXKVpD/view?usp=sharing"}]'::jsonb,
    'completed',
    true
),
(
    12,
    'PRJ-012',
    'Village Road Repair Initiative',
    'We have observed that there are large potholes at the entrance of our village, which have caused injuries to some bikers. To address this issue, we decided to repair the potholes using our own funds. After obtaining permission from our village Sarpanch, we filled the potholes with 4-6 trips of gravel, sourced from our government hospital. The total cost of the repair was approximately ₹5,000, which was contributed by our group members, with each member donating ₹200.',
    '2025-09-22',
    '22/09/2025',
    '["https://res.cloudinary.com/dbohmpxko/image/upload/v1758738325/WhatsApp_Image_2025-09-22_at_5.18.47_PM_1_indn4q.jpg"]'::jsonb,
    '["BqWpd38kDNk"]'::jsonb,
    '[]'::jsonb,
    'completed',
    true
)
ON CONFLICT (legacy_work_id) DO NOTHING;
