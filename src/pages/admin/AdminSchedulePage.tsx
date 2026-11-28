import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../i18n/LanguageContext';
import { Assignment, Job, Profile } from '../../types/database';
import { todayNY, shiftDate } from '../../lib/dates';

export const AdminSchedulePage: React.FC = () => {
  const { t } = useLang();
  const [workDate, setWorkDate] = useState(todayNY());
  const [jobs, setJobs] = useState<Job[]>([]);
  const [workers, setWorkers] = useState<Profile[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [jobId, setJobId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [startTime, setStartTime] = useState('7:30 AM');
  const [endTime, setEndTime] = useState('4:00 PM');
  const [notes, setNotes] = useState('');
  const [warning, setWarning] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [jRes, wRes, aRes] = await Promise.all([
      supabase.from('jobs').select('*').eq('status', 'active').order('job_number'),
      supabase.from('profiles').select('*').eq('is_active', true).order('full_name'),
      supabase.from('assignments').select('*, jobs(*), profiles(id, full_name, phone_e164)').eq('work_date', workDate)
    ]);
    setJobs((jRes.data as Job[]) || []);
    setWorkers((wRes.data as Profile[]) || []);
    setAssignments((aRes.data as Assignment[]) || []);
  }, [workDate]);

  useEffect(() => { load(); }, [load]);

  const addAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobId || !employeeId) return;
    const hasOverlap = assignments.some((a) => a.employee_id === employeeId);
    setWarning(hasOverlap ? t('overlapWarning') : null);
    await supabase.from('assignments').insert({
      job_id: jobId,
      employee_id: employeeId,
      work_date: workDate,
      start_time: startTime || null,
      end_time: endTime || null,
      notes: notes.trim() || null
    });
    setNotes('');
    await load();
  };

  const copyPrevDay = async () => {
    const prev = shiftDate(workDate, -1);
    const { data } = await supabase.from('assignments').select('*').eq('work_date', prev);
    if (!data || data.length === 0) return;
    const rows = data.map((r: any) => ({
      job_id: r.job_id,
      employee_id: r.employee_id,
      work_date: workDate,
      start_time: r.start_time,
      end_time: r.end_time,
      notes: r.notes
    }));
    await supabase.from('assignments').insert(rows);
    await load();
  };

  const remove = async (id: string) => {
    await supabase.from('assignments').delete().eq('id', id);
    await load();
  };

  return (
    <div>
      <div className="card">
        <div className="row between" style={{ marginBottom: 12 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} />
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={copyPrevDay}>
            {t('copyYesterday')}
          </button>
        </div>

        {warning && <div className="alert alert-warn">{warning}</div>}

        <form onSubmit={addAssignment}>
          <div className="row">
            <div className="field" style={{ flex: 1, minWidth: 180 }}>
              <label>{t('navJobs')}</label>
              <select value={jobId} onChange={(e) => setJobId(e.target.value)} required>
                <option value="">--</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 180 }}>
              <label>{t('navEmployees')}</label>
              <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required>
                <option value="">--</option>
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>{w.full_name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="row">
            <div className="field" style={{ flex: 1 }}>
              <input value={startTime} onChange={(e) => setStartTime(e.target.value)} placeholder="7:30 AM" />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <input value={endTime} onChange={(e) => setEndTime(e.target.value)} placeholder="4:00 PM" />
            </div>
          </div>
          <button type="submit" className="btn btn-primary">{t('assignWorker')}</button>
        </form>
      </div>

      {assignments.map((a) => (
        <div className="card" key={a.id}>
          <div className="row between">
            <div>
              <strong>{a.profiles?.full_name}</strong> → #{a.jobs?.job_number} {a.jobs?.title}
              <div className="muted">{a.start_time} – {a.end_time}</div>
            </div>
            <div className="row">
              <span className={`badge ${a.acknowledged_at ? 'badge-green' : 'badge-gray'}`}>
                {a.acknowledged_at ? t('acknowledged') : t('notAcknowledged')}
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => remove(a.id)}>✕</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
