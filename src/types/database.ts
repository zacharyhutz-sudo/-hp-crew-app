export type UserRole = 'employee' | 'office' | 'approver';
export type EntryStatus = 'open' | 'pending' | 'approved' | 'returned';

export interface Profile {
  id: string;
  full_name: string;
  phone_e164: string;
  role: UserRole;
  preferred_lang: 'en' | 'es';
  is_active: boolean;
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
  status: 'active' | 'archived';
  created_at: string;
}

export interface Assignment {
  id: string;
  job_id: string;
  employee_id: string;
  work_date: string; // YYYY-MM-DD in America/New_York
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
  job_id: string;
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
  time_entries?: Pick<TimeEntry, 'id' | 'work_date' | 'clock_in_at' | 'clock_out_at'>;
}
