export type UserRole = 'employee' | 'office' | 'approver';
export type EntryStatus = 'open' | 'pending' | 'approved' | 'returned';

export interface Profile {
  id: string;
  full_name: string;
  phone_e164: string;
  role: UserRole;
  preferred_lang: 'en' | 'es';
  is_active: boolean;
  qbo_employee_id?: string | null;
  created_at: string;
}

export interface Job {
  id: string;
  job_number: string;
  title: string;
  address: string;
  contact_info: string | null;
  access_code: string;
  instructions_en: string | null;
  instructions_es: string | null;
  site_ready: boolean;
  planned_crew_days?: number;
  qbo_customer_id?: string | null;
  qbo_estimate_id?: string | null;
  contract_amount?: number;
  customer_name?: string | null;
  customer_phone?: string | null;
  billing_address?: string | null;
  parking_notes?: string | null;
  scope_summary?: string | null;
  start_date?: string | null;
  target_end_date?: string | null;
  status: 'active' | 'archived';
  created_at: string;
}

export interface Assignment {
  id: string;
  job_id: string;
  employee_id: string;
  work_date: string;
  start_time: string | null;
  end_time: string | null;
  notes: string | null;
  acknowledged_at: string | null;
  jobs?: Job;
  profiles?: Pick<Profile, 'id' | 'full_name' | 'phone_e164'>;
}

export interface TimeBreak {
  id: string;
  time_entry_id: string;
  break_start_at: string;
  break_end_at: string | null;
}

export interface TimeEntry {
  id: string;
  employee_id: string;
  job_id: string | null;
  work_date: string;
  clock_in_at: string;
  clock_out_at: string | null;
  status: EntryStatus;
  approved_by: string | null;
  approved_at: string | null;
  jobs?: Pick<Job, 'id' | 'job_number' | 'title'>;
  profiles?: Pick<Profile, 'id' | 'full_name'>;
  time_breaks?: TimeBreak[];
}

export interface CorrectionRequest {
  id: string;
  time_entry_id: string;
  employee_id: string;
  reason: string;
  status: 'open' | 'resolved' | 'rejected';
  created_at: string;
  profiles?: Pick<Profile, 'id' | 'full_name'>;
}

export interface Subcontractor {
  id: string;
  company_name: string;
  contact_name: string | null;
  trade: string;
  phone: string | null;
  email: string | null;
  rate_notes: string | null;
  availability: string | null;
  payment_terms: string | null;
  w9_path: string | null;
  is_active: boolean;
  qbo_employee_id?: string | null;
  created_at: string;
  subcontractor_certificates?: SubcontractorCertificate[];
}

export interface SubcontractorCertificate {
  id: string;
  subcontractor_id: string;
  cert_type: 'workers_comp' | 'general_liability';
  carrier: string;
  policy_number: string | null;
  coverage_limits: string | null;
  endorsements: string | null;
  effective_date: string;
  expires_at: string;
  file_path: string | null;
  is_current: boolean;
  notes: string | null;
}

export interface WorkOrder {
  id: string;
  job_id: string;
  subcontractor_id: string;
  scope: string;
  agreed_amount: number | null;
  scheduled_date: string | null;
  status: 'draft' | 'accepted' | 'in_progress' | 'completed' | 'invoiced' | 'paid';
  notes: string | null;
  jobs?: Pick<Job, 'id' | 'job_number' | 'title'>;
  subcontractors?: Pick<Subcontractor, 'id' | 'company_name' | 'trade'>;
}

export interface JobMaterial {
  id: string;
  job_id: string;
  phase_name: string;
  item_description: string;
  supplied_by: 'hp' | 'customer' | 'subcontractor';
  required_by_date: string | null;
  status: 'needed' | 'ordered' | 'arrived';
  notes: string | null;
  jobs?: Pick<Job, 'id' | 'job_number' | 'title'>;
}

export interface Expense {
  id: string;
  job_id: string;
  submitted_by: string;
  expense_date: string;
  vendor: string;
  category: string;
  amount_cents: number;
  is_reimbursement: boolean;
  receipt_path: string | null;
  status: 'pending' | 'approved' | 'rejected';
  approved_by: string | null;
  approved_at: string | null;
  notes: string | null;
  jobs?: Pick<Job, 'id' | 'job_number' | 'title'>;
  profiles?: Pick<Profile, 'id' | 'full_name'>;
}

export interface DailyReport {
  id: string;
  job_id: string;
  author_id: string;
  report_date: string;
  completed_work: string;
  blockers: string | null;
  next_trade_needs: string | null;
  photo_paths: string[];
  created_at: string;
  jobs?: Pick<Job, 'id' | 'job_number' | 'title'>;
  profiles?: Pick<Profile, 'id' | 'full_name'>;
}

export interface LaborRate {
  employee_id: string;
  hourly_cost: number;
  updated_at: string;
}
