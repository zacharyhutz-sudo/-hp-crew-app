-- ============================================================================
-- HP Home Improvements — Phase 3 & Phase 4 (Non-QBO) Operations Schema
-- Covers Tasks 6, 7, 8, 9, 14, 15, 16, 17, 22, 23, and 24
-- Run in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. OPEN DECISIONS & FOLLOW-UPS (Task 24)
CREATE TABLE IF NOT EXISTS public.open_decisions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id          uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  question        text NOT NULL,
  owner_name      text NOT NULL,
  due_date        date,
  blocks_tomorrow boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolution_note text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- 2. CHRONOLOGICAL JOB PLANNING & DEPENDENCIES (Task 6)
CREATE TABLE IF NOT EXISTS public.job_phases (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id         uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  phase_name     text NOT NULL,
  trade          text,
  predecessor_id uuid REFERENCES public.job_phases(id) ON DELETE SET NULL,
  start_date     date,
  end_date       date,
  status         text NOT NULL DEFAULT 'scheduled'
                   CHECK (status IN ('scheduled', 'in_progress', 'delayed', 'done')),
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- 3. PERMITS & INSPECTIONS (Task 14)
CREATE TABLE IF NOT EXISTS public.permits (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id            uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  permit_type       text NOT NULL,
  permit_number     text,
  status            text NOT NULL DEFAULT 'applied'
                      CHECK (status IN ('applied', 'issued', 'inspection_scheduled', 'corrections_needed', 'passed')),
  inspection_date   date,
  corrections_notes text,
  follow_up_owner   text,
  blocks_work       boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- 4. PUNCH LISTS, CLOSEOUT & WARRANTY (Task 22)
CREATE TABLE IF NOT EXISTS public.punch_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id            uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  trade             text NOT NULL,
  description       text NOT NULL,
  return_visit_date date,
  is_warranty       boolean NOT NULL DEFAULT false,
  warranty_path     text,
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'scheduled', 'verified_complete')),
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- 5. CUSTOMER SELECTIONS & APPROVALS (Task 15)
CREATE TABLE IF NOT EXISTS public.customer_selections (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id            uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  product_name      text NOT NULL,
  model_finish      text,
  decision_deadline date,
  approved_date     date,
  approval_doc_path text,
  status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'ordered')),
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- 6. CHANGE ORDERS & EXTRA WORK (Task 16)
CREATE TABLE IF NOT EXISTS public.change_orders (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id            uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  title             text NOT NULL,
  requested_scope   text NOT NULL,
  owner_price       numeric(10,2),
  approval_doc_path text,
  status            text NOT NULL DEFAULT 'requested'
                      CHECK (status IN ('requested', 'priced', 'approved', 'released_to_crew', 'billed')),
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- 7. PURCHASING, DELIVERIES & RETURNS (Task 17)
CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id            uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  vendor            text NOT NULL,
  item_description  text NOT NULL,
  qty_ordered       numeric(8,2) NOT NULL DEFAULT 1,
  qty_received      numeric(8,2) NOT NULL DEFAULT 0,
  expected_delivery date,
  issue_notes       text,
  status            text NOT NULL DEFAULT 'ordered'
                      CHECK (status IN ('ordered', 'partial', 'delivered', 'return_needed', 'credited')),
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- 8. JOB CHECKS & BALANCES — 3-WAY MATCH (Task 7)
CREATE TABLE IF NOT EXISTS public.job_invoice_checks (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id    uuid NOT NULL REFERENCES public.work_orders(id) ON DELETE CASCADE,
  invoice_number   text,
  invoice_amount   numeric(10,2),
  prior_paid       numeric(10,2) NOT NULL DEFAULT 0,
  field_confirmed  boolean NOT NULL DEFAULT false,
  has_discrepancy  boolean NOT NULL DEFAULT false,
  discrepancy_note text,
  owner_reviewed   boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- 9. VEHICLES & TRAILER TAGS (Tasks 8 & 9)
CREATE TABLE IF NOT EXISTS public.vehicles (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text NOT NULL,
  vehicle_type     text NOT NULL DEFAULT 'truck' CHECK (vehicle_type IN ('truck', 'van', 'trailer')),
  plate_number     text,
  vin              text,
  current_mileage  integer DEFAULT 0,
  tag_expires_at   date,
  decal_confirmed  boolean NOT NULL DEFAULT false,
  next_service_due date,
  next_service_mi  integer,
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vehicle_service_logs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id      uuid NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  service_date    date NOT NULL DEFAULT public.ny_today(),
  mileage         integer,
  description     text NOT NULL,
  cost            numeric(10,2),
  is_driver_issue boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'completed' CHECK (status IN ('open_issue', 'scheduled', 'completed')),
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- 10. EQUIPMENT, TOOLS & RENTALS (Task 23)
CREATE TABLE IF NOT EXISTS public.equipment_checkouts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name     text NOT NULL,
  is_rental     boolean NOT NULL DEFAULT false,
  location_note text,
  assigned_to   text,
  return_due_at date,
  status        text NOT NULL DEFAULT 'checked_out' CHECK (status IN ('checked_out', 'returned')),
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- ROW-LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.open_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_phases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.punch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_selections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.change_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_invoice_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_service_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipment_checkouts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage open_decisions" ON public.open_decisions FOR ALL USING (public.is_admin_or_office()) WITH CHECK (public.is_admin_or_office());
CREATE POLICY "Admins manage job_phases" ON public.job_phases FOR ALL USING (public.is_admin_or_office()) WITH CHECK (public.is_admin_or_office());
CREATE POLICY "Admins manage permits" ON public.permits FOR ALL USING (public.is_admin_or_office()) WITH CHECK (public.is_admin_or_office());
CREATE POLICY "Admins manage punch_items" ON public.punch_items FOR ALL USING (public.is_admin_or_office()) WITH CHECK (public.is_admin_or_office());
CREATE POLICY "Admins manage customer_selections" ON public.customer_selections FOR ALL USING (public.is_admin_or_office()) WITH CHECK (public.is_admin_or_office());
CREATE POLICY "Admins manage change_orders" ON public.change_orders FOR ALL USING (public.is_admin_or_office()) WITH CHECK (public.is_admin_or_office());
CREATE POLICY "Admins manage purchase_orders" ON public.purchase_orders FOR ALL USING (public.is_admin_or_office()) WITH CHECK (public.is_admin_or_office());
CREATE POLICY "Approvers manage invoice checks" ON public.job_invoice_checks FOR ALL USING (public.is_approver()) WITH CHECK (public.is_approver());
CREATE POLICY "Admins manage vehicles" ON public.vehicles FOR ALL USING (public.is_admin_or_office()) WITH CHECK (public.is_admin_or_office());
CREATE POLICY "Admins manage vehicle_service_logs" ON public.vehicle_service_logs FOR ALL USING (public.is_admin_or_office()) WITH CHECK (public.is_admin_or_office());
CREATE POLICY "Admins manage equipment_checkouts" ON public.equipment_checkouts FOR ALL USING (public.is_admin_or_office()) WITH CHECK (public.is_admin_or_office());
