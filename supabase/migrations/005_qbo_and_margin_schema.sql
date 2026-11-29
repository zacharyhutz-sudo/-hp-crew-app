-- ============================================================================
-- HP Home Improvements — QuickBooks Online Sync & 30% Margin Schema
-- Run in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. QBO OAUTH CONNECTIONS (SERVER-ONLY: Zero client RLS policies!)
CREATE TABLE IF NOT EXISTS public.qbo_connections (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  realm_id           text NOT NULL UNIQUE,
  environment        text NOT NULL DEFAULT 'sandbox'
                       CHECK (environment IN ('sandbox', 'production')),
  access_token       text NOT NULL,
  refresh_token      text NOT NULL,
  access_expires_at  timestamptz NOT NULL,
  refresh_expires_at timestamptz NOT NULL,
  connected_by       uuid REFERENCES public.profiles(id),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- 2. QBO SYNC LOG (Idempotency & Error Tracking)
CREATE TABLE IF NOT EXISTS public.qbo_sync_log (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  direction     text NOT NULL CHECK (direction IN ('pull', 'push')),
  entity_type   text NOT NULL CHECK (entity_type IN ('estimate', 'employee', 'time_activity', 'purchase')),
  local_id      text NOT NULL,
  qbo_id        text,
  status        text NOT NULL CHECK (status IN ('success', 'error')),
  error_message text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Prevent duplicate successful pushes for the same local record
CREATE UNIQUE INDEX IF NOT EXISTS idx_qbo_sync_unique_push
  ON public.qbo_sync_log (entity_type, local_id)
  WHERE direction = 'push' AND status = 'success';

-- 3. ADD STABLE QBO IDs & CONTRACT AMOUNT TO EXISTING TABLES
ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS qbo_customer_id text,
  ADD COLUMN IF NOT EXISTS qbo_estimate_id text UNIQUE,
  ADD COLUMN IF NOT EXISTS contract_amount numeric(12,2) NOT NULL DEFAULT 0;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS qbo_employee_id text;

ALTER TABLE public.time_entries
  ADD COLUMN IF NOT EXISTS qbo_time_activity_id text;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS qbo_purchase_id text;

-- 4. OWNER-ONLY INTERNAL LABOR COST RATES (For 30% Margin Dashboard)
CREATE TABLE IF NOT EXISTS public.labor_rates (
  employee_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  hourly_cost numeric(8,2) NOT NULL DEFAULT 0 CHECK (hourly_cost >= 0),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- 5. STRICT ROW-LEVEL SECURITY (RLS)
ALTER TABLE public.qbo_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qbo_sync_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.labor_rates ENABLE ROW LEVEL SECURITY;

-- qbo_connections intentionally has NO client policies (service_role only)

CREATE POLICY "Approvers read qbo sync log"
  ON public.qbo_sync_log FOR SELECT
  USING (public.is_approver());

CREATE POLICY "Approvers manage labor rates"
  ON public.labor_rates FOR ALL
  USING (public.is_approver())
  WITH CHECK (public.is_approver());
