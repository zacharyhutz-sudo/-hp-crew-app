import React, { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../i18n/LanguageContext';
import { Assignment, Job, JobMaterial, Profile } from '../../types/database';
import { todayNY, shiftDate, formatShortDate } from '../../lib/dates';
import { formatPhoneDisplay } from '../../lib/phoneAuth';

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

  // Schedule Text Generator state
  const [txtEmpId, setTxtEmpId] = useState('');
  const [txtStart, setTxtStart] = useState(todayNY());
  const [txtEnd, setTxtEnd] = useState(todayNY());
  const [txtLang, setTxtLang] = useState<'en' | 'es'>('en');
  const [draftText, setDraftText] = useState('');
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const textBoxRef = useRef<HTMLDivElement | null>(null);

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

  const buildScheduleText = useCallback(
    async (empId: string, start: string, end: string, lang: 'en' | 'es') => {
      const worker = workers.find((w) => w.id === empId);
      if (!worker || !start || !end) {
        setDraftText('');
        return;
      }
      setGenerating(true);
      const { data: rows } = await supabase
        .from('assignments')
        .select('*, jobs(*)')
        .eq('employee_id', empId)
        .gte('work_date', start)
        .lte('work_date', end)
        .order('work_date', { ascending: true })
        .order('start_time', { ascending: true });

      const list = (rows as Assignment[]) || [];
      const jobIds = Array.from(new Set(list.map((a) => a.job_id).filter(Boolean)));

      let materialsByJob = new Map<string, JobMaterial[]>();
      if (jobIds.length > 0) {
        const { data: matRows } = await supabase
          .from('job_materials')
          .select('*')
          .in('job_id', jobIds)
          .neq('status', 'arrived');
        for (const m of (matRows as JobMaterial[]) || []) {
          const arr = materialsByJob.get(m.job_id) || [];
          arr.push(m);
          materialsByJob.set(m.job_id, arr);
        }
      }

      const firstName = worker.full_name.split(' ')[0];
      const isEs = lang === 'es';
      const headerDate =
        start === end
          ? formatShortDate(start, lang)
          : `${formatShortDate(start, lang)} – ${formatShortDate(end, lang)}`;

      if (list.length === 0) {
        setDraftText(
          isEs
            ? `Hola ${firstName}, no tienes trabajos programados para ${headerDate}.`
            : `Hi ${firstName}, you have no jobs scheduled for ${headerDate}.`
        );
        setGenerating(false);
        return;
      }

      const lines: string[] = [
        isEs
          ? `Hola ${firstName}, aquí está tu horario (${headerDate}):`
          : `Hi ${firstName}, here is your schedule (${headerDate}):`,
        ''
      ];

      for (const a of list) {
        const job = a.jobs;
        if (!job) continue;
        const dayLabel = formatShortDate(a.work_date, lang);
        const timeStr = a.start_time ? ` (${a.start_time}${a.end_time ? ` - ${a.end_time}` : ''})` : '';
        lines.push(`${dayLabel}${timeStr}`);
        lines.push(`${isEs ? 'Trabajo' : 'Job'}: #${job.job_number} ${job.title}`);
        lines.push(`${isEs ? 'Dirección' : 'Address'}: ${job.address}`);
        if (job.access_code) {
          lines.push(`${isEs ? 'Código' : 'Door/Gate Code'}: ${job.access_code}`);
        }
        const instr = isEs
          ? job.instructions_es || job.instructions_en
          : job.instructions_en || job.instructions_es;
        if (instr) {
          lines.push(`${isEs ? 'Instrucciones' : 'Instructions'}: ${instr}`);
        }
        if (a.notes) {
          lines.push(`${isEs ? 'Notas' : 'Notes'}: ${a.notes}`);
        }
        const mats = materialsByJob.get(job.id) || [];
        if (mats.length > 0) {
          const matList = mats.map((m) => `${m.item_description} (${m.phase_name})`).join(', ');
          lines.push(`${isEs ? 'Materiales' : 'Materials needed'}: ${matList}`);
        }
        lines.push('');
      }

      lines.push(
        isEs
          ? 'Por favor confirma de recibido en la app o responde a este mensaje.'
          : 'Please acknowledge in the app or reply to confirm.'
      );

      setDraftText(lines.join('\n').trim());
      setGenerating(false);
    },
    [workers]
  );

  useEffect(() => {
    if (txtEmpId) {
      buildScheduleText(txtEmpId, txtStart, txtEnd, txtLang);
    }
  }, [txtEmpId, txtStart, txtEnd, txtLang, buildScheduleText]);

  const selectWorkerForText = (empId: string, defaultDate?: string) => {
    const w = workers.find((x) => x.id === empId);
    setTxtEmpId(empId);
    if (w) setTxtLang(w.preferred_lang === 'es' ? 'es' : 'en');
    if (defaultDate) {
      setTxtStart(defaultDate);
      setTxtEnd(defaultDate);
    }
    setTimeout(() => textBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const selectedTextWorker = workers.find((w) => w.id === txtEmpId) || null;

  const openMessages = () => {
    if (!selectedTextWorker || !draftText.trim()) return;
    window.location.href = `sms:${selectedTextWorker.phone_e164}?&body=${encodeURIComponent(draftText)}`;
  };

  const copyText = async () => {
    if (!draftText.trim()) return;
    await navigator.clipboard.writeText(draftText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div>
      <div className="card">
        <div className="row between" style={{ marginBottom: 12 }}>
          <div className="field" style={{ marginBottom: 0, flex: 1 }}>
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
              <label>Start time</label>
              <input value={startTime} onChange={(e) => setStartTime(e.target.value)} placeholder="7:30 AM" />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>End time</label>
              <input value={endTime} onChange={(e) => setEndTime(e.target.value)} placeholder="4:00 PM" />
            </div>
          </div>
          <div className="field">
            <label>Notes / materials to bring (optional)</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Bring tile wet saw & thinset" />
          </div>
          <button type="submit" className="btn btn-primary">{t('assignWorker')}</button>
        </form>
      </div>

      {assignments.map((a) => (
        <div className="card" key={a.id}>
          <div className="row between">
            <div>
              <button
                type="button"
                onClick={() => selectWorkerForText(a.employee_id, workDate)}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  font: 'inherit',
                  fontWeight: 700,
                  color: '#1D6FA5',
                  textDecoration: 'underline',
                  cursor: 'pointer'
                }}
              >
                {a.profiles?.full_name}
              </button>{' '}
              → #{a.jobs?.job_number} {a.jobs?.title}
              <div className="muted">{a.start_time} – {a.end_time}{a.notes ? ` · ${a.notes}` : ''}</div>
            </div>
            <div className="row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => selectWorkerForText(a.employee_id, workDate)}
              >
                Text
              </button>
              <span className={`badge ${a.acknowledged_at ? 'badge-green' : 'badge-gray'}`}>
                {a.acknowledged_at ? t('acknowledged') : t('notAcknowledged')}
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => remove(a.id)}>✕</button>
            </div>
          </div>
        </div>
      ))}

      {/* Schedule Text Message Generator */}
      <div className="card" ref={textBoxRef}>
        <h3>Schedule Text Generator</h3>
        <p className="muted" style={{ marginBottom: 14 }}>
          Click any employee's name above or pick them below to generate a ready-to-send schedule text with job addresses, door codes, instructions, and needed materials.
        </p>

        <div className="row">
          <div className="field" style={{ flex: 2 }}>
            <label>Employee</label>
            <select
              value={txtEmpId}
              onChange={(e) => {
                const id = e.target.value;
                setTxtEmpId(id);
                const w = workers.find((x) => x.id === id);
                if (w) setTxtLang(w.preferred_lang === 'es' ? 'es' : 'en');
              }}
            >
              <option value="">-- Select employee --</option>
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.full_name} ({formatPhoneDisplay(w.phone_e164)})
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>Language</label>
            <select value={txtLang} onChange={(e) => setTxtLang(e.target.value as 'en' | 'es')}>
              <option value="en">English</option>
              <option value="es">Español</option>
            </select>
          </div>
        </div>

        <div className="row" style={{ marginBottom: 12 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setTxtStart(workDate); setTxtEnd(workDate); }}>
            Selected Day
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { const tm = shiftDate(todayNY(), 1); setTxtStart(tm); setTxtEnd(tm); }}>
            Tomorrow
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setTxtStart(workDate); setTxtEnd(shiftDate(workDate, 4)); }}>
            5-Day Range
          </button>
        </div>

        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label>From Date</label>
            <input type="date" value={txtStart} onChange={(e) => setTxtStart(e.target.value)} />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>To Date</label>
            <input type="date" value={txtEnd} onChange={(e) => setTxtEnd(e.target.value)} />
          </div>
        </div>

        {txtEmpId && (
          <>
            <div className="field">
              <label>Message Preview (editable)</label>
              <textarea
                rows={8}
                style={{ minHeight: 170 }}
                value={generating ? 'Generating...' : draftText}
                onChange={(e) => setDraftText(e.target.value)}
              />
            </div>
            <div className="action-row">
              <button type="button" className="btn btn-primary" disabled={!draftText.trim() || generating} onClick={openMessages}>
                Open in Messages ({selectedTextWorker ? formatPhoneDisplay(selectedTextWorker.phone_e164) : ''})
              </button>
              <button type="button" className="btn btn-secondary" disabled={!draftText.trim() || generating} onClick={copyText}>
                {copied ? 'Copied!' : 'Copy Text'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
