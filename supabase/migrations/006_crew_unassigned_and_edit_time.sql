-- ============================================================================
-- HP Home Improvements — Crew Unassigned Clock-In & Self-Edit Time Migration
-- Run in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Allow unassigned / general time entries (job_id nullable)
ALTER TABLE public.time_entries
  ALTER COLUMN job_id DROP NOT NULL;

-- 2. Update clock_in RPC so p_job_id is optional (defaults to NULL)
CREATE OR REPLACE FUNCTION public.clock_in(p_job_id uuid DEFAULT NULL)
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

-- 3. Allow crew members to edit their own UNAPPROVED clock-in / clock-out times
--    with full audit_log recording (approved entries remain locked)
CREATE OR REPLACE FUNCTION public.update_own_time_entry(
  p_entry_id uuid,
  p_clock_in_at timestamptz,
  p_clock_out_at timestamptz,
  p_reason text DEFAULT 'Employee time adjustment'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_before jsonb;
  v_after jsonb;
  v_status text;
  v_owner uuid;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Inactive or unauthorized user';
  END IF;

  SELECT employee_id, status, to_jsonb(t)
  INTO v_owner, v_status, v_before
  FROM public.time_entries t
  WHERE id = p_entry_id;

  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Time entry not found';
  END IF;

  IF v_owner <> v_uid THEN
    RAISE EXCEPTION 'You can only edit your own time entries';
  END IF;

  IF v_status = 'approved' THEN
    RAISE EXCEPTION 'Approved entries are locked — ask a payroll approver to reopen';
  END IF;

  IF p_clock_in_at IS NULL THEN
    RAISE EXCEPTION 'Clock-in time is required';
  END IF;

  IF p_clock_out_at IS NOT NULL AND p_clock_out_at <= p_clock_in_at THEN
    RAISE EXCEPTION 'Clock-out time must be after clock-in time';
  END IF;

  UPDATE public.time_entries
  SET
    clock_in_at = p_clock_in_at,
    clock_out_at = p_clock_out_at,
    work_date = (p_clock_in_at AT TIME ZONE 'America/New_York')::date,
    status = CASE WHEN p_clock_out_at IS NULL THEN 'open' ELSE 'pending' END
  WHERE id = p_entry_id;

  SELECT to_jsonb(t) INTO v_after FROM public.time_entries t WHERE id = p_entry_id;

  INSERT INTO public.audit_log (table_name, record_id, actor_id, action, reason, before_json, after_json)
  VALUES (
    'time_entries',
    p_entry_id,
    v_uid,
    'employee_edit',
    COALESCE(NULLIF(trim(p_reason), ''), 'Employee time adjustment'),
    v_before,
    v_after
  );
END;
$$;
