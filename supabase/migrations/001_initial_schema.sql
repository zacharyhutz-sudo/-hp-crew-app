-- ============================================================================
-- HP Home Improvements — Crew Management App (Phase 1 / v1.0)
-- Supabase PostgreSQL Schema, Server-Timestamp RPCs, Audit Log & Strict RLS
-- Run this entire file in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------

-- Profiles (linked 1:1 to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id             uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name      text NOT NULL,
  phone_e164     text NOT NULL UNIQUE,
  role           text NOT NULL DEFAULT 'employee'
                   CHECK (role IN ('employee', 'office', 'approver')),
  preferred_lang text NOT NULL DEFAULT 'en'
                   CHECK (preferred_lang IN ('en', 'es')),
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Jobs (keyed by QuickBooks Online Estimate Number in job_number)
CREATE TABLE IF NOT EXISTS public.jobs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_number      text NOT NULL UNIQUE,
  title           text NOT NULL,
  address         text NOT NULL,
  contact_info    text,
  access_code     text NOT NULL DEFAULT '',
  instructions_en text,
  instructions_es text,
  site_ready      boolean NOT NULL DEFAULT true,
  status          text NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'archived')),
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Daily Crew Assignments
CREATE TABLE IF NOT EXISTS public.assignments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id          uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  employee_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  work_date       date NOT NULL,
  start_time      text,
  end_time        text,
  notes           text,
  acknowledged_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assignments_emp_date
  ON public.assignments (employee_id, work_date);

CREATE INDEX IF NOT EXISTS idx_assignments_date
  ON public.assignments (work_date);

-- Time Entries (Server timestamps; Saturday-Friday pay week in America/New_York)
CREATE TABLE IF NOT EXISTS public.time_entries (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  job_id       uuid NOT NULL REFERENCES public.jobs(id) ON DELETE RESTRICT,
  work_date    date NOT NULL,
  clock_in_at  timestamptz NOT NULL DEFAULT now(),
  clock_out_at timestamptz,
  status       text NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open', 'pending', 'approved', 'returned')),
  approved_by  uuid REFERENCES public.profiles(id),
  approved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Enforce at most ONE active open shift per worker at any moment
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_shift_per_worker
  ON public.time_entries (employee_id)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_time_entries_emp_date
  ON public.time_entries (employee_id, work_date);

CREATE INDEX IF NOT EXISTS idx_time_entries_date_status
  ON public.time_entries (work_date, status);

-- Unpaid Breaks
CREATE TABLE IF NOT EXISTS public.time_breaks (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  time_entry_id  uuid NOT NULL REFERENCES public.time_entries(id) ON DELETE CASCADE,
  break_start_at timestamptz NOT NULL DEFAULT now(),
  break_end_at   timestamptz
);

-- Enforce at most ONE open break per time entry
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_break_per_entry
  ON public.time_breaks (time_entry_id)
  WHERE break_end_at IS NULL;

-- Employee Correction Requests
CREATE TABLE IF NOT EXISTS public.correction_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  time_entry_id uuid NOT NULL REFERENCES public.time_entries(id) ON DELETE CASCADE,
  employee_id   uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason        text NOT NULL,
  status        text NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open', 'resolved', 'rejected')),
  resolved_by   uuid REFERENCES public.profiles(id),
  resolved_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Append-Only Audit Log (tracks approvals, reopens, and manual edits)
CREATE TABLE IF NOT EXISTS public.audit_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name  text NOT NULL,
  record_id   uuid NOT NULL,
  actor_id    uuid REFERENCES public.profiles(id),
  action      text NOT NULL,
  reason      text,
  before_json jsonb,
  after_json  jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. HELPER FUNCTIONS (SECURITY DEFINER)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ny_today()
RETURNS date
LANGUAGE sql
STABLE
AS $$
  SELECT (now() AT TIME ZONE 'America/New_York')::date;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles
  WHERE id = auth.uid() AND is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.is_approver()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND is_active = true AND role = 'approver'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_office()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND is_active = true AND role IN ('approver', 'office')
  );
$$;

-- ----------------------------------------------------------------------------
-- 3. SERVER-TIMESTAMP TIME CLOCK & APPROVAL RPCS
-- ----------------------------------------------------------------------------

-- Clock In (or Switch Job: automatically closes any prior open shift & break)
CREATE OR REPLACE FUNCTION public.clock_in(p_job_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_open_id uuid;
  v_new_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Inactive or unauthorized user';
  END IF;

  -- Close any existing open shift (and its open break) before opening a new one
  SELECT id INTO v_open_id
  FROM public.time_entries
  WHERE employee_id = v_uid AND status = 'open'
  LIMIT 1;

  IF v_open_id IS NOT NULL THEN
    UPDATE public.time_breaks
    SET break_end_at = now()
    WHERE time_entry_id = v_open_id AND break_end_at IS NULL;

    UPDATE public.time_entries
    SET clock_out_at = now(), status = 'pending'
    WHERE id = v_open_id;
  END IF;

  INSERT INTO public.time_entries (employee_id, job_id, work_date, clock_in_at, status)
  VALUES (v_uid, p_job_id, public.ny_today(), now(), 'open')
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$$;

-- Clock Out
CREATE OR REPLACE FUNCTION public.clock_out()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_open_id uuid;
BEGIN
  SELECT id INTO v_open_id
  FROM public.time_entries
  WHERE employee_id = v_uid AND status = 'open'
  LIMIT 1;

  IF v_open_id IS NULL THEN
    RAISE EXCEPTION 'No active shift to clock out';
  END IF;

  UPDATE public.time_breaks
  SET break_end_at = now()
  WHERE time_entry_id = v_open_id AND break_end_at IS NULL;

  UPDATE public.time_entries
  SET clock_out_at = now(), status = 'pending'
  WHERE id = v_open_id;
END;
$$;

-- Start Unpaid Break
CREATE OR REPLACE FUNCTION public.start_break()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_open_id uuid;
  v_break_id uuid;
BEGIN
  SELECT id INTO v_open_id
  FROM public.time_entries
  WHERE employee_id = v_uid AND status = 'open'
  LIMIT 1;

  IF v_open_id IS NULL THEN
    RAISE EXCEPTION 'No active shift for break';
  END IF;

  INSERT INTO public.time_breaks (time_entry_id, break_start_at)
  VALUES (v_open_id, now())
  RETURNING id INTO v_break_id;

  RETURN v_break_id;
END;
$$;

-- End Unpaid Break
CREATE OR REPLACE FUNCTION public.end_break()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_open_id uuid;
BEGIN
  SELECT id INTO v_open_id
  FROM public.time_entries
  WHERE employee_id = v_uid AND status = 'open'
  LIMIT 1;

  IF v_open_id IS NULL THEN
    RAISE EXCEPTION 'No active shift';
  END IF;

  UPDATE public.time_breaks
  SET break_end_at = now()
  WHERE time_entry_id = v_open_id AND break_end_at IS NULL;
END;
$$;

-- Approve & Lock Time Entry (payroll approvers only)
CREATE OR REPLACE FUNCTION public.approve_time_entry(p_entry_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF NOT public.is_approver() THEN
    RAISE EXCEPTION 'Only payroll approvers can approve time entries';
  END IF;

  SELECT to_jsonb(t) INTO v_before FROM public.time_entries t WHERE id = p_entry_id;
  IF v_before IS NULL THEN
    RAISE EXCEPTION 'Time entry not found';
  END IF;

  UPDATE public.time_entries
  SET status = 'approved', approved_by = auth.uid(), approved_at = now()
  WHERE id = p_entry_id;

  SELECT to_jsonb(t) INTO v_after FROM public.time_entries t WHERE id = p_entry_id;

  INSERT INTO public.audit_log (table_name, record_id, actor_id, action, reason, before_json, after_json)
  VALUES ('time_entries', p_entry_id, auth.uid(), 'approve', 'Payroll approval', v_before, v_after);
END;
$$;

-- Reopen Locked Time Entry with Mandatory Audit Reason (payroll approvers only)
CREATE OR REPLACE FUNCTION public.reopen_time_entry(p_entry_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF NOT public.is_approver() THEN
    RAISE EXCEPTION 'Only payroll approvers can reopen locked entries';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'A written reason is required to reopen an approved entry';
  END IF;

  SELECT to_jsonb(t) INTO v_before FROM public.time_entries t WHERE id = p_entry_id;

  UPDATE public.time_entries
  SET status = 'pending', approved_by = NULL, approved_at = NULL
  WHERE id = p_entry_id;

  SELECT to_jsonb(t) INTO v_after FROM public.time_entries t WHERE id = p_entry_id;

  INSERT INTO public.audit_log (table_name, record_id, actor_id, action, reason, before_json, after_json)
  VALUES ('time_entries', p_entry_id, auth.uid(), 'reopen', trim(p_reason), v_before, v_after);
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. ROW-LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.time_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.time_breaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- PROFILES
CREATE POLICY "Users read own profile"
  ON public.profiles FOR SELECT
  USING (id = auth.uid() OR public.is_admin_or_office());

CREATE POLICY "Users update own language"
  ON public.profiles FOR UPDATE
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid()
    AND role = (SELECT role FROM public.profiles WHERE id = auth.uid())
    AND is_active = (SELECT is_active FROM public.profiles WHERE id = auth.uid())
  );

CREATE POLICY "Approvers manage all profiles"
  ON public.profiles FOR ALL
  USING (public.is_approver())
  WITH CHECK (public.is_approver());

-- JOBS (Employees see ONLY jobs assigned to them — protects door codes & addresses)
CREATE POLICY "Admins and office manage jobs"
  ON public.jobs FOR ALL
  USING (public.is_admin_or_office())
  WITH CHECK (public.is_admin_or_office());

CREATE POLICY "Employees read assigned jobs only"
  ON public.jobs FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.assignments a
      WHERE a.job_id = jobs.id AND a.employee_id = auth.uid()
    )
  );

-- ASSIGNMENTS
CREATE POLICY "Admins and office manage assignments"
  ON public.assignments FOR ALL
  USING (public.is_admin_or_office())
  WITH CHECK (public.is_admin_or_office());

CREATE POLICY "Employees read own assignments"
  ON public.assignments FOR SELECT
  USING (employee_id = auth.uid());

CREATE POLICY "Employees acknowledge own assignments"
  ON public.assignments FOR UPDATE
  USING (employee_id = auth.uid())
  WITH CHECK (employee_id = auth.uid());

-- TIME ENTRIES (Reads via RLS; writes via server-timestamp RPCs)
CREATE POLICY "Employees read own time entries"
  ON public.time_entries FOR SELECT
  USING (employee_id = auth.uid() OR public.is_approver());

CREATE POLICY "Approvers manage unlocked time entries"
  ON public.time_entries FOR UPDATE
  USING (public.is_approver() AND status <> 'approved')
  WITH CHECK (public.is_approver());

-- TIME BREAKS
CREATE POLICY "Read own or approver breaks"
  ON public.time_breaks FOR SELECT
  USING (
    public.is_approver()
    OR EXISTS (
      SELECT 1 FROM public.time_entries te
      WHERE te.id = time_breaks.time_entry_id AND te.employee_id = auth.uid()
    )
  );

-- CORRECTION REQUESTS
CREATE POLICY "Employees manage own correction requests"
  ON public.correction_requests FOR SELECT
  USING (employee_id = auth.uid() OR public.is_approver());

CREATE POLICY "Employees create own correction requests"
  ON public.correction_requests FOR INSERT
  WITH CHECK (employee_id = auth.uid());

CREATE POLICY "Approvers resolve correction requests"
  ON public.correction_requests FOR UPDATE
  USING (public.is_approver())
  WITH CHECK (public.is_approver());

-- AUDIT LOG (Read-only for approvers; populated via SECURITY DEFINER RPCs)
CREATE POLICY "Approvers read audit log"
  ON public.audit_log FOR SELECT
  USING (public.is_approver());
