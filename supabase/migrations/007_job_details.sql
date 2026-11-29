-- ============================================================================
-- HP Home Improvements — Expanded Job Details Migration
-- Run in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS customer_name   text,
  ADD COLUMN IF NOT EXISTS customer_phone  text,
  ADD COLUMN IF NOT EXISTS billing_address text,
  ADD COLUMN IF NOT EXISTS parking_notes   text,
  ADD COLUMN IF NOT EXISTS scope_summary   text,
  ADD COLUMN IF NOT EXISTS start_date      date,
  ADD COLUMN IF NOT EXISTS target_end_date date;
