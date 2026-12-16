import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { TimeEntry } from '../../types/database';
import { todayNY, getPayWeekRange, shiftDate, formatShortDate, formatTimeNY, computeNetHours, computeBreakMinutes } from '../../lib/dates';

function toLocalDatetimeInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const MyHoursPage = ({initialDate}:{initialDate?:string}) => {
  const [openIds,setOpenIds]=useState<string[]>([]);
  const [failed,setFailed]=useState(false);
  const version=React.useRef(0);
  const { profile } = useAuth();
  const { lang, t } = useLang();
  const [anchorDate, setAnchorDate] = useState(initialDate||todayNY());
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [loading, setLoading] = useState(true);

  // Edit time state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editIn, setEditIn] = useState('');
  const [editOut, setEditOut] = useState('');
  const [editReason, setEditReason] = useState('');

  // Correction note state
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const range = getPayWeekRange(anchorDate);

  const load = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    const request=++version.current;
    const [{data,error},corrections]=await Promise.all([supabase
      .from('time_entries')
      .select('*, jobs(id, job_number, title), time_breaks(*)')
      .eq('employee_id', profile.id)
      .gte('work_date', range.start)
      .lte('work_date', range.end)
      .order('clock_in_at', { ascending: false }),
      supabase.from('correction_requests').select('time_entry_id').eq('employee_id',profile.id).eq('status','open')]);
    if(request!==version.current)return;
    setFailed(!!(error||corrections.error));
    setOpenIds((corrections.data||[]).map(x=>x.time_entry_id));
    setEntries((data as TimeEntry[]) || []);
    setLoading(false);
  }, [profile, range.start, range.end]);

  useEffect(() => { load(); }, [load]);

  const totalHours = entries.reduce((sum, e) => sum + computeNetHours(e), 0);

  const move=(date:string)=>{
    setAnchorDate(date);setEditingId(null);setCorrectingId(null);setNotice(null);setErrMsg(null);setReason('');
  };
  const startEdit = (entry: TimeEntry) => {
    setCorrectingId(null);
    setErrMsg(null);
    setNotice(null);
    setEditingId(entry.id);
    setEditIn(toLocalDatetimeInput(entry.clock_in_at));
    setEditOut(toLocalDatetimeInput(entry.clock_out_at));
    setEditReason('');
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId || !editIn) return;
    setBusy(true); setErrMsg(null); setNotice(null);
    const { error } = await supabase.rpc('update_own_time_entry', {
      p_entry_id: editingId,
      p_clock_in_at: new Date(editIn).toISOString(),
      p_clock_out_at: editOut ? new Date(editOut).toISOString() : null,
      p_reason: editReason.trim() || 'Employee time adjustment'
    });
    setBusy(false);
    if (error) {
      setErrMsg(error.message);
      return;
    }
    setEditingId(null);
    setNotice(t('timeUpdated'));
    await load();
  };

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !correctingId || !reason.trim() || busy || openIds.includes(correctingId)) return;
    setBusy(true);setErrMsg(null);
    const { error } = await supabase.from('correction_requests').insert({
      time_entry_id: correctingId,
      employee_id: profile.id,
      reason: reason.trim()
    });
    setBusy(false);
    if(error){setErrMsg(t('offlineWarning'));return;}
    if (!error) {
      setOpenIds(ids=>[...ids,correctingId]);
      setNotice(t('correctionSubmitted'));
      setCorrectingId(null);
      setReason('');
    }
  };

  return (
    <div>
      <div className="card">
        <div className="row between">
          <div>
            <div className="muted">{t('payWeek')}</div>
            <strong>{formatShortDate(range.start, lang)} – {formatShortDate(range.end, lang)}</strong>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="muted">{t('weeklyTotal')}</div>
            <strong style={{ fontSize: 22 }}>{totalHours.toFixed(2)} {t('hoursShort')}</strong>
          </div>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => move(shiftDate(anchorDate, -7))}>
            ← {t('prevWeek')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => move(shiftDate(anchorDate, 7))}>
            {t('nextWeek')} →
          </button>
        </div>
      </div>

      {range.start!==getPayWeekRange(todayNY()).start&&<button className="btn btn-secondary btn-block batch" disabled={busy} onClick={()=>move(todayNY())}>{lang==='es'?'Esta semana':'This week'}</button>}
      {failed&&<div role="alert" className="card"><button className="btn btn-secondary" onClick={load}>{lang==='es'?'Reintentar':'Retry'}</button></div>}
      {!loading&&!failed&&<div className="card hours-split">
        <div><span>{t('statusApproved')}</span><strong>{entries.filter(e=>e.status==='approved').reduce((n,e)=>n+computeNetHours(e),0).toFixed(2)} h</strong></div>
        <div><span>{t('statusPending')}</span><strong>{entries.filter(e=>e.status==='pending').reduce((n,e)=>n+computeNetHours(e),0).toFixed(2)} h</strong></div>
        <div><span>{lang==='es'?'Correcciones':'Corrections'}</span><strong>{entries.filter(e=>openIds.includes(e.id)).length}</strong></div>
      </div>}
      {!loading&&!failed&&!entries.length&&<p className="card muted">{lang==='es'?'Sin registros esta semana.':'No shifts this week.'}</p>}
      {notice && <div className="alert alert-ok">{notice}</div>}
      {errMsg && <div className="alert alert-error">{errMsg}</div>}

      {loading ? (
        <div className="card">{t('loading')}</div>
      ) : (
        !failed&&entries.map((entry,index) => {
          const hrs = computeNetHours(entry);
          const breakMins = computeBreakMinutes(entry.time_breaks);
          const isMissingOut = !entry.clock_out_at && entry.work_date < todayNY();
          const statusClass =
            entry.status === 'approved'
              ? 'badge-green'
              : entry.status === 'returned' || isMissingOut
              ? 'badge-red'
              : 'badge-warn';
          const statusText = isMissingOut
            ? t('missingClockOut')
            : entry.status === 'approved'
            ? t('statusApproved')
            : entry.status === 'returned'
            ? t('statusReturned')
            : entry.status === 'open'
            ? t('statusOpen')
            : t('statusPending');

          return (
            <React.Fragment key={entry.id}>
            {entries[index-1]?.work_date!==entry.work_date&&<div className="row between group-title">
              <strong>{formatShortDate(entry.work_date,lang)}</strong>
              <b>{entries.filter(e=>e.work_date===entry.work_date).reduce((n,e)=>n+computeNetHours(e),0).toFixed(2)} h</b></div>}
            <div className="card">
              <div className="row between">
                <strong>{entry.jobs?'#'+entry.jobs.job_number:t('unassignedJob')}</strong>
                {openIds.includes(entry.id)&&<span className="badge badge-warn">{lang==='es'?'En revisión':'Correction requested'}</span>}
                <span className={`badge ${statusClass}`}>{statusText}</span>
              </div>
              <p style={{ margin: '6px 0 4px' }}>
                {entry.jobs?.title}
              </p>
              <p className="muted">
                {formatTimeNY(entry.clock_in_at, lang)} – {formatTimeNY(entry.clock_out_at, lang)}
                {breakMins > 0 ? ` · ${breakMins}m ${t('breakShort')}` : ''} · <strong>{entry.clock_out_at ? hrs.toFixed(2)+' '+t('hoursShort') : '—'}</strong>
              </p>

              {entry.status !== 'approved' && (
                <div className="row" style={{ marginTop: 10 }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => startEdit(entry)}>
                    {t('editTime')}
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy||openIds.includes(entry.id)} onClick={() => { setReason('');setEditingId(null); setCorrectingId(entry.id); }}>
                    {t('requestCorrection')}
                  </button>
                </div>
              )}

              {editingId === entry.id && (
                <form onSubmit={saveEdit} style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #E2E8F0' }}>
                  <div className="row">
                    <div className="field" style={{ flex: 1 }}>
                      <label>{t('clockInLabel')}</label>
                      <input type="datetime-local" value={editIn} onChange={(e) => setEditIn(e.target.value)} required />
                    </div>
                    <div className="field" style={{ flex: 1 }}>
                      <label>{t('clockOutLabel')}</label>
                      <input type="datetime-local" value={editOut} onChange={(e) => setEditOut(e.target.value)} />
                    </div>
                  </div>
                  <div className="field">
                    <label>{t('editReasonLabel')}</label>
                    <input value={editReason} onChange={(e) => setEditReason(e.target.value)} placeholder={lang==='es'?'Olvidé registrar mi salida':'Forgot to clock out'} />
                  </div>
                  <div className="action-row">
                    <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{t('save')}</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingId(null)}>{t('cancel')}</button>
                  </div>
                </form>
              )}

              {correctingId === entry.id && (
                <form onSubmit={submitCorrection} style={{ marginTop: 12 }}>
                  <div className="field">
                    <label>{t('correctionReason')}</label>
                    <textarea value={reason} onChange={(e) => setReason(e.target.value)} required />
                  </div>
                  <div className="action-row">
                    <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{t('submitCorrection')}</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCorrectingId(null)}>{t('cancel')}</button>
                  </div>
                </form>
              )}
            </div></React.Fragment>
          );
        })
      )}
    </div>
  );
};
