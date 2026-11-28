-- ============================================================================
-- HP Home Improvements — Phase 2 Operations Schema (Non-QBO)
-- Covers: Subcontractors, WC & GL Certificates, Work Orders, Job Progress &
-- Materials, Receipts/Expenses/Reimbursements, Daily Field Reports & Photos
-- Run in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. STORAGE BUCKET FOR PRIVATE OPS FILES (Receipts, Photos, W-9s, COIs)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('hp-ops-files', 'hp-ops-files', false)
ON CONFLICT (id) DO NOTHING;

-- Storage RLS: Authenticated users can upload into receipts/ or daily-reports/
CREATE POLICY "Authenticated upload receipts and daily photos"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'hp-ops-files'
    AND (
      name LIKE 'receipts/' || auth.uid()::text || '/%'
      OR name LIKE 'daily-reports/' || auth.uid()::text || '/%'
      OR public.is_admin_or_office()
    )
  );

-- Storage RLS: Users read own uploads; admins/office read all ops files
CREATE POLICY "Read own uploads or admin read all ops files"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'hp-ops-files'
    AND (
      name LIKE 'receipts/' || auth.uid()::text || '/%'
      OR name LIKE 'daily-reports/' || auth.uid()::text || '/%'
      OR public.is_admin_or_office()
    )
  );

-- ----------------------------------------------------------------------------
-- 2. EXTEND EXISTING JOBS TABLE (Task 5: Planned vs. Actual Crew Days)
-- ----------------------------------------------------------------------------
ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS planned_crew_days numeric(6,2) DEFAULT 0;

-- ----------------------------------------------------------------------------
-- 3. SUBCONTRACTORS, COIs & WORK ORDERS (Tasks 2, 3, 4)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subcontractors (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name   text NOT NULL,
  contact_name   text,
  trade          text NOT NULL,
  phone          text,
  email          text,
  rate_notes     text,
  availability   text,
  payment_terms  text,
  w9_path        text,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subcontractor_certificates (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subcontractor_id uuid NOT NULL REFERENCES public.subcontractors(id) ON DELETE CASCADE,
  cert_type        text NOT NULL CHECK (cert_type IN ('workers_comp', 'general_liability')),
  carrier          text NOT NULL,
  policy_number    text,
  coverage_limits  text,
  endorsements     text,
  effective_date   date NOT NULL,
  expires_at       date NOT NULL,
  file_path        text,
  is_current       boolean NOT NULL DEFAULT true,
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sub_certs_sub_type
  ON public.subcontractor_certificates (subcontractor_id, cert_type, expires_at DESC);

CREATE TABLE IF NOT EXISTS public.work_orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id           uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  subcontractor_id uuid NOT NULL REFERENCES public.subcontractors(id) ON DELETE RESTRICT,
  scope            text NOT NULL,
  agreed_amount    numeric(10,2),
  scheduled_date   date,
  status           text NOT NULL DEFAULT 'accepted'
                     CHECK (status IN ('draft', 'accepted', 'in_progress', 'completed', 'invoiced', 'paid')),
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 4. NEXT-PHASE MATERIALS TRACKER (Task 5)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.job_materials (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id           uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  phase_name       text NOT NULL,
  item_description text NOT NULL,
  supplied_by      text NOT NULL DEFAULT 'hp'
                     CHECK (supplied_by IN ('hp', 'customer', 'subcontractor')),
  required_by_date date,
  status           text NOT NULL DEFAULT 'needed'
                     CHECK (status IN ('needed', 'ordered', 'arrived')),
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. RECEIPTS, EXPENSES & EMPLOYEE REIMBURSEMENTS (Tasks 18 & 1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expenses (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id           uuid NOT NULL REFERENCES public.jobs(id) ON DELETE RESTRICT,
  submitted_by     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  expense_date     date NOT NULL DEFAULT public.ny_today(),
  vendor           text NOT NULL,
  category         text NOT NULL DEFAULT 'materials',
  amount_cents     integer NOT NULL CHECK (amount_cents > 0),
  is_reimbursement boolean NOT NULL DEFAULT false,
  receipt_path     text,
  status           text NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'approved', 'rejected')),
  approved_by      uuid REFERENCES public.profiles(id),
  approved_at      timestamptz,
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date_status
  ON public.expenses (expense_date, status);

-- ----------------------------------------------------------------------------
-- 6. DAILY FIELD REPORTS & JOB PHOTOS (Task 21)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_reports (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id           uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  author_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  report_date      date NOT NULL DEFAULT public.ny_today(),
  completed_work   text NOT NULL,
  blockers         text,
  next_trade_needs text,
  photo_paths      text[] NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_daily_reports_job_date
  ON public.daily_reports (job_id, report_date DESC);

-- ----------------------------------------------------------------------------
-- 7. ROW-LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.subcontractors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subcontractor_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_reports ENABLE ROW LEVEL SECURITY;

-- Subcontractors, Certificates & Work Orders (Admin/Office only — protects rates & W-9s)
CREATE POLICY "Admins and office manage subcontractors"
  ON public.subcontractors FOR ALL
  USING (public.is_admin_or_office())
  WITH CHECK (public.is_admin_or_office());

CREATE POLICY "Admins and office manage certificates"
  ON public.subcontractor_certificates FOR ALL
  USING (public.is_admin_or_office())
  WITH CHECK (public.is_admin_or_office());

CREATE POLICY "Admins and office manage work orders"
  ON public.work_orders FOR ALL
  USING (public.is_admin_or_office())
  WITH CHECK (public.is_admin_or_office());

-- Job Materials (Admins/Office full access; assigned employees read-only)
CREATE POLICY "Admins and office manage job materials"
  ON public.job_materials FOR ALL
  USING (public.is_admin_or_office())
  WITH CHECK (public.is_admin_or_office());

CREATE POLICY "Employees read materials for assigned jobs"
  ON public.job_materials FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.assignments a
      WHERE a.job_id = job_materials.job_id AND a.employee_id = auth.uid()
    )
  );

-- Expenses & Reimbursements
CREATE POLICY "Employees read own expenses"
  ON public.expenses FOR SELECT
  USING (submitted_by = auth.uid() OR public.is_approver());

CREATE POLICY "Employees submit own expenses"
  ON public.expenses FOR INSERT
  WITH CHECK (
    submitted_by = auth.uid()
    AND status = 'pending'
    AND approved_by IS NULL
  );

CREATE POLICY "Approvers manage all expenses"
  ON public.expenses FOR ALL
  USING (public.is_approver())
  WITH CHECK (public.is_approver());

-- Daily Field Reports
CREATE POLICY "Read own or admin daily reports"
  ON public.daily_reports FOR SELECT
  USING (author_id = auth.uid() OR public.is_admin_or_office());

CREATE POLICY "Authenticated users create own daily reports"
  ON public.daily_reports FOR INSERT
  WITH CHECK (author_id = auth.uid());

CREATE POLICY "Admins manage daily reports"
  ON public.daily_reports FOR ALL
  USING (public.is_admin_or_office())
  WITH CHECK (public.is_admin_or_office());
