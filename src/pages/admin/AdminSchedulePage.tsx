import { useFilter } from '../../lib/viewState';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../i18n/LanguageContext';
import { Assignment, Job, JobMaterial, Profile } from '../../types/database';
import { todayNY, shiftDate, getPayWeekRange, formatShortDate } from '../../lib/dates';
import { formatPhoneDisplay } from '../../lib/phoneAuth';

function expandDateRange(start: string, end: string): string[] {
  if (!start || !end || end < start) return [];
  const dates: string[] = [];
  let cur = start;
  let guard = 0;
  while (cur <= end && guard < 31) {
    dates.push(cur);
    cur = shiftDate(cur, 1);
    guard += 1;
  }
  return dates;
}

export const AdminSchedulePage = ({todayOnly=false}:{todayOnly?:boolean}) => {
  const { lang, t } = useLang();

  // Independent Schedule Board week state (Sat -> Fri)
  const [single,setSingle]=useFilter('singleDay',false);
  const [editing,setEditing]=useState<Assignment|null>(null);
  const [editError,showError]=useState('');
  const modal=useRef<HTMLDialogElement>(null);
  useEffect(()=>{if(editing) modal.current?.showModal();else modal.current?.close()},[editing]);
  const [boardAnchor, setBoardAnchor] = useFilter('boardAnchor', todayNY());
  const boardRange = getPayWeekRange(boardAnchor);
  const weekDays = expandDateRange(boardRange.start, boardRange.end);

  const [boardView, setBoardView] = useFilter<'day' | 'worker'>('boardView', 'day');
  const [filterJobId, setFilterJobId] = useFilter('filterJobId', '');
  const [filterWorkerId, setFilterWorkerId] = useFilter('filterWorkerId', '');

  // Shared data
  const [jobs, setJobs] = useState<Job[]>([]);
  const [workers, setWorkers] = useState<Profile[]>([]);
  const [weekAssignments, setWeekAssignments] = useState<Assignment[]>([]);

  // Multi-Day / Multi-Worker Assigner state (decoupled from board)
  const [assignJobId, setAssignJobId] = useState('');
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [selectedDates, setSelectedDates] = useState<string[]>([shiftDate(todayNY(), 1)]);
  const [useRangeMode, setUseRangeMode] = useState(false);
  const [rangeStart, setRangeStart] = useState(shiftDate(todayNY(), 1));
  const [rangeEnd, setRangeEnd] = useState(shiftDate(todayNY(), 5));
  const [startTime, setStartTime] = useState('7:30 AM');
  const [endTime, setEndTime] = useState('4:00 PM');
  const [notes, setNotes] = useState('');
  const [assignMsg, setAssignMsg] = useState<string | null>(null);
  const [assignWarn, setAssignWarn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Schedule Text Generator state
  const [txtEmpId, setTxtEmpId] = useState('');
  const [txtStart, setTxtStart] = useState(boardRange.start);
  const [txtEnd, setTxtEnd] = useState(boardRange.end);
  const [txtLang, setTxtLang] = useState<'en' | 'es'>('en');
  const [draftText, setDraftText] = useState('');
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const textBoxRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    const [jRes, wRes, aRes] = await Promise.all([
      supabase.from('jobs').select('*').eq('status', 'active').order('job_number'),
      supabase.from('profiles').select('*').eq('is_active', true).order('full_name'),
      supabase
        .from('assignments')
        .select('*, jobs(*), profiles(id, full_name, phone_e164)')
        .gte('work_date', boardRange.start)
        .lte('work_date', boardRange.end)
        .order('work_date', { ascending: true })
        .order('start_time', { ascending: true })
    ]);
    if(aRes.error||jRes.error||wRes.error)setAssignWarn('Could not load the full schedule. Refresh before making changes.');
    setJobs((jRes.data as Job[]) || []);
    setWorkers((wRes.data as Profile[]) || []);
    setWeekAssignments((aRes.data as Assignment[]) || []);
  }, [boardRange.start, boardRange.end]);

  useEffect(() => { load(); }, [load]);

  const toggleEmp = (id: string) => {
    setSelectedEmpIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleDate = (d: string) => {
    setSelectedDates((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  };

  const activeAssignDates = useRangeMode ? expandDateRange(rangeStart, rangeEnd) : selectedDates;

  const bulkAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignJobId || selectedEmpIds.length === 0 || activeAssignDates.length === 0) return;
    setBusy(true);
    setAssignMsg(null);
    setAssignWarn(null);

    // Fetch existing assignments across target dates to skip exact duplicates & warn on overlaps
    const { data: existing,error:checkError } = await supabase
      .from('assignments')
      .select('employee_id, job_id, work_date')
      .in('employee_id', selectedEmpIds)
      .in('work_date', activeAssignDates);

    if(checkError){setAssignWarn(checkError.message);setBusy(false);return;}
    const exactSet = new Set((existing || []).map((r: any) => `${r.employee_id}|${r.job_id}|${r.work_date}`));
    const empDaySet = new Set((existing || []).map((r: any) => `${r.employee_id}|${r.work_date}`));

    const toInsert: any[] = [];
    let overlapCount = 0;

    for (const empId of selectedEmpIds) {
      for (const dt of activeAssignDates) {
        if (exactSet.has(`${empId}|${assignJobId}|${dt}`)) continue;
        if (empDaySet.has(`${empId}|${dt}`)) overlapCount += 1;
        toInsert.push({
          job_id: assignJobId,
          employee_id: empId,
          work_date: dt,
          start_time: startTime || null,
          end_time: endTime || null,
          notes: notes.trim() || null
        });
      }
    }

    if (toInsert.length > 0) {
      const { error } = await supabase.from('assignments').insert(toInsert);
      if (error) {
        setAssignWarn(error.message);
      } else {
        setAssignMsg(`Added ${toInsert.length} shift${toInsert.length > 1 ? 's' : ''}.`);
        if (overlapCount > 0) {
          setAssignWarn(`Note: ${overlapCount} shift${overlapCount > 1 ? 's' : ''} overlapped an existing job on the same day.`);
        }
        setNotes('');
      }
    } else {
      setAssignMsg('All selected workers are already assigned to that job on those dates.');
    }

    setBusy(false);
    await load();
  };

  const copyWeekToNext = async () => {
    if (weekAssignments.length === 0) return;
    if (!window.confirm(`Copy all ${weekAssignments.length} shifts from this week into next week?`)) return;
    setBusy(true);
    const rows = weekAssignments.map((a) => ({
      job_id: a.job_id,
      employee_id: a.employee_id,
      work_date: shiftDate(a.work_date, 7),
      start_time: a.start_time,
      end_time: a.end_time,
      notes: a.notes
    }));
    const {data,error:lookup}=await supabase.from('assignments').select('employee_id,job_id,work_date')
      .gte('work_date',shiftDate(boardRange.start,7)).lte('work_date',shiftDate(boardRange.end,7));
    if(lookup){setAssignWarn(lookup.message);setBusy(false);return;}
    const seen=new Set((data||[]).map(a=>[a.employee_id,a.job_id,a.work_date].join('|')));
    const fresh=rows.filter(a=>{
      const key=[a.employee_id,a.job_id,a.work_date].join('|');
      if(seen.has(key))return false;
      seen.add(key);return true;
    });
    if(!fresh.length){setAssignWarn('These shifts already exist next week.');setBusy(false);return;}
    const {error}=await supabase.from('assignments').insert(fresh);
    if(error){setAssignWarn(error.message);setBusy(false);return;}
    setAssignWarn(null);
    setBoardAnchor(shiftDate(boardAnchor, 7));
    setAssignMsg(`Copied ${fresh.length} shifts to next week.`);
    setBusy(false);
  };

  const removeAssignment = async (id: string) => {
    if(busy||!window.confirm('Remove this assignment from the schedule?'))return;
    setBusy(true);
    const {error}=await supabase.from('assignments').delete().eq('id', id).select('id').single();
    setBusy(false);
    if(error){setAssignWarn(error.message);return;}
    await load();
  };

  async function updateShift(ev:React.FormEvent<HTMLFormElement>){
    ev.preventDefault();
    if(!editing||busy)return;
    const form=new FormData(ev.currentTarget);
    const value=(field:string)=>String(form.get(field)||'').trim();
    const work_date=value('date'),job_id=value('job');
    setBusy(true);
    try{
      const {data}=await supabase.from('assignments').select('id').eq('employee_id',editing.employee_id)
        .eq('job_id',job_id).eq('work_date',work_date).neq('id',editing.id).throwOnError();
      if(data?.length){showError('This assignment already exists.');return;}
      await supabase.from('assignments').update({job_id,work_date,start_time:value('start')||null,
        end_time:value('end')||null,notes:value('notes')||null,acknowledged_at:null})
        .eq('id',editing.id).eq('work_date',editing.work_date).eq('job_id',editing.job_id).select('id').single().throwOnError();
      setEditing(null);setBoardAnchor(work_date);setAssignMsg('Shift updated. Awaiting crew confirmation.');
      if(filterJobId && job_id!==filterJobId)setFilterJobId('');
      if(work_date>=boardRange.start&&work_date<=boardRange.end)await load();
    }catch{showError('Unable to update. Refresh the schedule and try again.');}
    finally{setBusy(false);}
  }
  // --- Schedule Text Generator ---
  const buildScheduleText = useCallback(
    async (empId: string, start: string, end: string, msgLang: 'en' | 'es') => {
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
      const materialsByJob = new Map<string, JobMaterial[]>();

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
      const isEs = msgLang === 'es';
      const headerDate =
        start === end
          ? formatShortDate(start, msgLang)
          : `${formatShortDate(start, msgLang)} – ${formatShortDate(end, msgLang)}`;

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
        const dayLabel = formatShortDate(a.work_date, msgLang);
        const timeStr = a.start_time ? ` (${a.start_time}${a.end_time ? ` - ${a.end_time}` : ''})` : '';
        lines.push(`${dayLabel}${timeStr}`);
        lines.push(`${isEs ? 'Trabajo' : 'Job'}: #${job.job_number} ${job.title}`);
        lines.push(`${isEs ? 'Dirección' : 'Address'}: ${job.address}`);
        if (job.access_code) lines.push(`${isEs ? 'Código' : 'Door/Gate Code'}: ${job.access_code}`);
        const instr = isEs ? job.instructions_es || job.instructions_en : job.instructions_en || job.instructions_es;
        if (instr) lines.push(`${isEs ? 'Instrucciones' : 'Instructions'}: ${instr}`);
        if (a.notes) lines.push(`${isEs ? 'Notas' : 'Notes'}: ${a.notes}`);
        const mats = materialsByJob.get(job.id) || [];
        if (mats.length > 0) {
          lines.push(`${isEs ? 'Materiales' : 'Materials needed'}: ${mats.map((m) => `${m.item_description} (${m.phase_name})`).join(', ')}`);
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
    if (txtEmpId) buildScheduleText(txtEmpId, txtStart, txtEnd, txtLang);
  }, [txtEmpId, txtStart, txtEnd, txtLang, buildScheduleText]);

  const selectWorkerForText = (empId: string, start: string, end: string) => {
    const w = workers.find((x) => x.id === empId);
    setTxtEmpId(empId);
    if (w) setTxtLang(w.preferred_lang === 'es' ? 'es' : 'en');
    setTxtStart(start);
    setTxtEnd(end);
    setTimeout(() => textBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const selectedTextWorker = workers.find((w) => w.id === txtEmpId) || null;
  const crewOnly = workers.filter((w) => w.role === 'employee');

  const filteredAssignments = weekAssignments.filter((a) => {
    if (filterJobId && a.job_id !== filterJobId) return false;
    if (filterWorkerId && a.employee_id !== filterWorkerId) return false;
    return true;
  });

  useEffect(()=>{
    if(todayOnly){setBoardView('day');setBoardAnchor(todayNY());setSingle(true);setFilterJobId('');setFilterWorkerId('');}
  },[todayOnly]);
  const shiftCountPreview = selectedEmpIds.length * activeAssignDates.length;

  return (
    <div>
      {/* 1. MULTI-DAY / MULTI-WORKER ASSIGNER */}
      <dialog className="sheet" ref={modal} onCancel={e=>{e.preventDefault();if(!busy)setEditing(null)}}>
        {editing&&<form key={editing.id} onSubmit={updateShift}>
          <h3>Edit shift · {editing.profiles?.full_name}</h3>
          <div className="field"><label>Job<select required name="job" defaultValue={editing.job_id}>
            {!jobs.some(j=>j.id===editing.job_id)&&<option value={editing.job_id}>{editing.jobs?.title}</option>}
            {jobs.map(j=><option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}</select></label></div>
          <div className="field"><label>Date<input required type="date" name="date" defaultValue={editing.work_date}/></label></div>
          <div className="row">{(['start','end'] as const).map(k=><div className="field" key={k}><label>{k==='start'?'Start':'End'}<input name={k} defaultValue={editing[k==='start'?'start_time':'end_time']||''}/></label></div>)}</div>
          <div className="field"><label>Notes<textarea name="notes" defaultValue={editing.notes||''}/></label></div>
          <p className="muted">The worker will need to acknowledge this shift again.</p>
          {editError&&<p role="alert">{editError}</p>}
          <button disabled={busy} className="btn btn-primary">{t('save')}</button> <button disabled={busy} type="button" className="btn btn-secondary" onClick={()=>setEditing(null)}>{t('cancel')}</button>
        </form>}
      </dialog>
        {assignMsg && <div className="alert alert-ok">{assignMsg}</div>}
        {assignWarn && <div className="alert alert-warn">{assignWarn}</div>}

      <details className="card fold"><summary>Assign crew · Multiple days</summary>
        <form onSubmit={bulkAssign}>
          <div className="field">
            <label>{t('navJobs')}</label>
            <select value={assignJobId} onChange={(e) => setAssignJobId(e.target.value)} required>
              <option value="">-- Select job --</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <div className="row between">
              <label style={{ marginBottom: 0 }}>Select Workers ({selectedEmpIds.length})</label>
              <div className="row">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedEmpIds((crewOnly.length ? crewOnly : workers).map((w) => w.id))}>All Crew</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedEmpIds([])}>Clear</button>
              </div>
            </div>
            <div className="chip-grid">
              {workers.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`chip ${selectedEmpIds.includes(w.id) ? 'selected' : ''}`}
                  onClick={() => toggleEmp(w.id)}
                >
                  {w.full_name}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <div className="row between">
              <label style={{ marginBottom: 0 }}>Select Days ({activeAssignDates.length})</label>
              <div className="row">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setUseRangeMode(false); setSelectedDates(weekDays.slice(2, 7)); }}>Mon–Fri</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setUseRangeMode(false); setSelectedDates([shiftDate(todayNY(), 1)]); }}>Tomorrow</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setUseRangeMode((v) => !v)}>
                  {useRangeMode ? 'Day Chips' : 'Date Range'}
                </button>
              </div>
            </div>

            {useRangeMode ? (
              <div className="row" style={{ marginTop: 8 }}>
                <div className="field" style={{ flex: 1 }}>
                  <label>From</label>
                  <input type="date" value={rangeStart} onChange={(e) => setRangeStart(e.target.value)} />
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>To</label>
                  <input type="date" value={rangeEnd} onChange={(e) => setRangeEnd(e.target.value)} />
                </div>
              </div>
            ) : (
              <div className="chip-grid">
                {weekDays.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`chip ${selectedDates.includes(d) ? 'selected' : ''}`}
                    onClick={() => toggleDate(d)}
                  >
                    {formatShortDate(d, lang)}
                  </button>
                ))}
              </div>
            )}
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

          <button type="submit" className="btn btn-primary btn-block" disabled={busy || shiftCountPreview === 0 || !assignJobId}>
            {shiftCountPreview > 0
              ? `Assign ${selectedEmpIds.length} worker${selectedEmpIds.length > 1 ? 's' : ''} × ${activeAssignDates.length} day${activeAssignDates.length > 1 ? 's' : ''} (${shiftCountPreview})`
              : t('assignWorker')}
          </button>
        </form>
      </details>

      {/* 2. INDEPENDENT MULTI-DAY SCHEDULE BOARD */}
      <div className="card">
        <div className="row between" style={{ marginBottom: 12 }}>
          <div>
            <div className="muted">{single?'Day schedule':'Week schedule · Sat – Fri'}</div>
            <strong style={{ fontSize: 17 }}>
              {single?formatShortDate(boardAnchor,lang):formatShortDate(boardRange.start,lang)+' – '+formatShortDate(boardRange.end,lang)}
            </strong>
          </div>
          <div className="board-nav">
            <button className="btn btn-secondary" aria-pressed={single} onClick={()=>{setSingle(!single);setBoardView('day')}}>{single?'Show week':'Single day'}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBoardAnchor(shiftDate(boardAnchor, single?-1:-7))}>← Prev</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBoardAnchor(todayNY())}>{single?'Today':'This week'}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBoardAnchor(shiftDate(boardAnchor, single?1:7))}>Next →</button>
          </div>
        </div>

        <div className="sub-tabs" style={{ marginBottom: 12 }}>
          <button type="button" className={`sub-tab-btn ${boardView === 'day' ? 'active' : ''}`} onClick={() => setBoardView('day')}>By day</button>
          <button type="button" className={`sub-tab-btn ${boardView === 'worker' ? 'active' : ''}`} onClick={() => {setSingle(false);setBoardView('worker')}}>By worker</button>
        </div>

        <details className="fold">
          <summary>Filters and tools{(filterJobId||filterWorkerId)?' · Filtered':''}</summary>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <label>Filter Job</label>
            <select value={filterJobId} onChange={(e) => setFilterJobId(e.target.value)}>
              <option value="">All jobs</option>
              {jobs.map((j) => <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}
            </select>
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>Filter Worker</label>
            <select value={filterWorkerId} onChange={(e) => setFilterWorkerId(e.target.value)}>
              <option value="">All workers</option>
              {workers.map((w) => <option key={w.id} value={w.id}>{w.full_name}</option>)}
            </select>
          </div>
        </div>

        {!single && weekAssignments.length > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={copyWeekToNext}>
            Copy Entire Week → Next Week
          </button>
        )}
        </details>
      </div>

      {/* BOARD VIEW A: BY DAY */}
      {boardView === 'day' &&
        (single?[boardAnchor]:weekDays).map((day) => {
          const dayItems = filteredAssignments.filter((a) => a.work_date === day);
          const scheduledIds = new Set(weekAssignments.filter((a) => a.work_date === day).map((a) => a.employee_id));
          const unscheduledCrew = (crewOnly.length ? crewOnly : workers).filter((w) => !scheduledIds.has(w.id));
          const empCounts = new Map<string, number>();
          for (const item of dayItems) empCounts.set(item.employee_id, (empCounts.get(item.employee_id) || 0) + 1);

          return (
            <div className="card schedule-day" key={day}>
              <div className="day-header">
                <strong>{formatShortDate(day, lang)}</strong>
                <div className="row">
                  <span className="badge badge-gray">{dayItems.length} scheduled</span>
                  {unscheduledCrew.length > 0 && (
                    <span className="muted" style={{ fontSize: 12 }}>
                      Free: {unscheduledCrew.map((w) => w.full_name.split(' ')[0]).join(', ')}
                    </span>
                  )}
                </div>
              </div>
              {dayItems.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>No shifts scheduled.</p>
              ) : (
                dayItems.map((a) => {
                  const hasOverlap = (empCounts.get(a.employee_id) || 0) > 1;
                  return (
                    <div key={a.id} className="row between" style={{ padding: '8px 0', borderTop: '1px solid #F1F5F9' }}>
                      <div>
                        <button
                          type="button"
                          onClick={() => selectWorkerForText(a.employee_id, day, day)}
                          style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 700, color: '#1D6FA5', textDecoration: 'underline', cursor: 'pointer' }}
                        >
                          {a.profiles?.full_name}
                        </button>{' '}
                        → #{a.jobs?.job_number} {a.jobs?.title}
                        {hasOverlap && <span className="badge badge-warn" style={{ marginLeft: 6 }}>2+ jobs</span>}
                        <div className="muted">{a.start_time} – {a.end_time}{a.notes ? ` · ${a.notes}` : ''}</div>
                      </div>
                      <div className="row">
                        <span className={`badge ${a.acknowledged_at ? 'badge-green' : 'badge-gray'}`}>
                          {a.acknowledged_at ? '✓' : 'Pending'}
                        </span>
                        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={()=>{showError('');setEditing(a)}}>Edit</button>
                        <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => removeAssignment(a.id)}>Remove</button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          );
        })}

      {/* BOARD VIEW B: BY WORKER */}
      {boardView === 'worker' &&
        workers
          .filter((w) => !filterWorkerId || w.id === filterWorkerId)
          .map((w) => {
            const wItems = filteredAssignments.filter((a) => a.employee_id === w.id);
            return (
              <div className="card" key={w.id}>
                <div className="day-header">
                  <div>
                    <strong>{w.full_name}</strong>{' '}
                    <span className="muted">({wItems.length} shift{wItems.length === 1 ? '' : 's'})</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => selectWorkerForText(w.id, boardRange.start, boardRange.end)}
                  >
                    Text Week Schedule
                  </button>
                </div>
                {wItems.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>Unscheduled this week.</p>
                ) : (
                  wItems.map((a) => (
                    <div key={a.id} className="row between" style={{ padding: '7px 0', borderTop: '1px solid #F1F5F9' }}>
                      <div>
                        <strong>{formatShortDate(a.work_date, lang)}</strong> → #{a.jobs?.job_number} {a.jobs?.title}
                        <div className="muted">{a.start_time} – {a.end_time}{a.notes ? ` · ${a.notes}` : ''}</div>
                      </div>
                      <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={()=>{showError('');setEditing(a)}}>Edit</button>
                        <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => removeAssignment(a.id)}>Remove</button>
                    </div>
                  ))
                )}
              </div>
            );
          })}

      {/* 3. SCHEDULE TEXT MESSAGE GENERATOR */}
      <div className="card" ref={textBoxRef}>
        <h3>Schedule Text Generator</h3>
        <p className="muted" style={{ marginBottom: 14 }}>
          Click any employee's name above or pick them below to generate an English or Spanish schedule text with job addresses, door codes, instructions, and needed materials.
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
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { const tm = shiftDate(todayNY(), 1); setTxtStart(tm); setTxtEnd(tm); }}>
            Tomorrow
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setTxtStart(boardRange.start); setTxtEnd(boardRange.end); }}>
            Full Week (Sat–Fri)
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
              <button
                type="button"
                className="btn btn-primary"
                disabled={!draftText.trim() || generating}
                onClick={() => {
                  if (!selectedTextWorker || !draftText.trim()) return;
                  window.location.href = `sms:${selectedTextWorker.phone_e164}?&body=${encodeURIComponent(draftText)}`;
                }}
              >
                Open in Messages ({selectedTextWorker ? formatPhoneDisplay(selectedTextWorker.phone_e164) : ''})
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!draftText.trim() || generating}
                onClick={async () => {
                  if (!draftText.trim()) return;
                  await navigator.clipboard.writeText(draftText);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? 'Copied!' : 'Copy Text'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
