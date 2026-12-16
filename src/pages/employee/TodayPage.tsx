import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { Assignment, TimeEntry } from '../../types/database';
import { todayNY, formatTimeNY, formatElapsed } from '../../lib/dates';

export const TodayPage: React.FC = () => {
  const { profile } = useAuth();
  const { lang, t } = useLang();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [activeEntry, setActiveEntry] = useState<TimeEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setErrorMsg(null);
    const today = todayNY();
    const [asgnRes, entryRes] = await Promise.all([
      supabase
        .from('assignments')
        .select('*, jobs(*)')
        .eq('employee_id', profile.id)
        .eq('work_date', today)
        .order('start_time', { ascending: true }),
      supabase
        .from('time_entries')
        .select('*, jobs(id, job_number, title), time_breaks(*)')
        .eq('employee_id', profile.id)
        .eq('status', 'open')
        .maybeSingle()
    ]);

    if (asgnRes.error || entryRes.error) {
      setErrorMsg(t('offlineWarning'));
    } else {
      setAssignments((asgnRes.data as Assignment[]) || []);
      setActiveEntry((entryRes.data as TimeEntry) || null);
    }
    setLoading(false);
  }, [profile, t]);

  useEffect(() => {
    loadData();
    const interval = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(interval);
  }, [loadData]);

  const activeBreak = activeEntry?.time_breaks?.find((b) => !b.break_end_at) || null;

  const runRpc = async (fn: string, params: Record<string, any> = {}) => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    const { error } = await supabase.rpc(fn, params);
    setBusy(false);
    if (error) {
      setErrorMsg(error.message || t('offlineWarning'));
      return;
    }
    await loadData();
  };

  const acknowledge = async (assignmentId: string) => {
    if (busy) return;
    setBusy(true);
    const { error } = await supabase
      .from('assignments')
      .update({ acknowledged_at: new Date().toISOString() })
      .eq('id', assignmentId);
    setBusy(false);
    if (error) setErrorMsg(t('offlineWarning'));
    else await loadData();
  };

  if (loading) return <div className="card">{t('loading')}</div>;

  return (
    <div>
      {errorMsg && <div className="alert alert-error">{errorMsg}</div>}

      {/* Active Time Clock Banner */}
      {activeEntry && (
        <div className="card" style={{ borderColor: '#4B9CD3', borderWidth: 2 }}>
          <div className="row between">
            <span className="badge badge-green">{activeEntry.work_date<todayNY()?t('missingClockOuts'):t('activeShift')}</span>
            <strong className="mono">{activeEntry.work_date<todayNY()?activeEntry.work_date:formatElapsed(activeEntry.clock_in_at, activeEntry.time_breaks)}</strong>
          </div>
          <h3 style={{ marginTop: 10 }}>
            {activeEntry.jobs
              ? `${activeEntry.jobs.job_number ? `#${activeEntry.jobs.job_number} — ` : ''}${activeEntry.jobs.title}`
              : t('unassignedJob')}
          </h3>
          <p className="muted">
            {t('clockedInSince')}: {formatTimeNY(activeEntry.clock_in_at, lang)}
          </p>
          {activeBreak && (
            <div className="alert alert-warn" style={{ marginTop: 8 }}>
              {t('onBreak')} ({formatTimeNY(activeBreak.break_start_at, lang)})
            </div>
          )}
          <div className="action-row" style={{ marginTop: 12 }}>
            {activeBreak ? (
              <button type="button" className="btn btn-primary" style={{ flex: 1 }} disabled={busy} onClick={() => runRpc('end_break')}>
                {t('endBreak')}
              </button>
            ) : (
              <button type="button" className="btn btn-secondary" style={{ flex: 1 }} disabled={busy} onClick={() => runRpc('start_break')}>
                {t('startBreak')}
              </button>
            )}
            <button
              type="button"
              className="btn btn-danger"
              style={{ flex: 1 }}
              disabled={busy}
              onClick={() => { if (window.confirm(t('confirmClockOut'))) runRpc('clock_out'); }}
            >
              {t('clockOut')}
            </button>
          </div>
        </div>
      )}

      {/* Quick Unassigned Clock-In Card (Always available when not clocked into an unassigned shift) */}
      {!activeEntry && (
        <div className="card">
          <div className="row between">
            <div>
              <h3 style={{ margin: 0 }}>{t('clockIn')}</h3>
              <p className="muted" style={{ margin: '4px 0 0' }}>{t('unassignedJob')}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-block"
            style={{ marginTop: 12 }}
            disabled={busy}
            onClick={() => runRpc('clock_in', { p_job_id: null })}
          >
            {t('clockInUnassigned')}
          </button>
        </div>
      )}

      {/* Today's Assignments */}
      <h2 style={{ margin: '8px 0 12px', fontSize: 19 }}>{t('todaysAssignment')}</h2>
      {assignments.length === 0 ? (
        <div className="card">
          <h3>{t('noJobAssigned')}</h3>
          <p className="muted">{t('noJobAssignedSub')}</p>
        </div>
      ) : (
        assignments.map((a) => {
          const job = a.jobs;
          if (!job) return null;
          const instructions =
            lang === 'es'
              ? job.instructions_es || job.instructions_en
              : job.instructions_en || job.instructions_es;
          const mapsUrl = `https://maps.google.com/?q=${encodeURIComponent(job.address)}`;
          const isCurrentJob = activeEntry?.job_id === job.id;

          return (
            <div className="card" key={a.id}>
              <div className="row between">
                <span className="mono muted">#{job.job_number}</span>
                <span className={`badge ${job.site_ready ? 'badge-green' : 'badge-warn'}`}>
                  {job.site_ready ? t('siteReady') : t('siteNotReady')}
                </span>
              </div>
              <h3 style={{ marginTop: 6 }}>{job.title}</h3>
              <p style={{ margin: '4px 0' }}>{job.address}</p>
              {(a.start_time || a.end_time) && (
                <p className="muted">{a.start_time || ''} {a.end_time ? `– ${a.end_time}` : ''}</p>
              )}
              {job.access_code && (
                <p style={{ margin: '8px 0' }}>
                  <strong>{t('doorCode')}:</strong> <span className="mono">{job.access_code}</span>
                </p>
              )}
              {job.contact_info && (
                <p className="muted"><strong>{t('supervisorContact')}:</strong> {job.contact_info}</p>
              )}
              {job.parking_notes && (
                <p style={{ marginTop: 6 }}><strong>Parking / Access:</strong> {job.parking_notes}</p>
              )}
              {job.scope_summary && (
                <p style={{ marginTop: 6 }}><strong>Scope:</strong> {job.scope_summary}</p>
              )}
              {instructions && (
                <p style={{ marginTop: 8 }}><strong>{t('instructions')}:</strong> {instructions}</p>
              )}
              {a.notes && <p className="muted">{a.notes}</p>}

              <div className="action-row" style={{ marginTop: 14 }}>
                <a className="btn btn-secondary" href={mapsUrl} target="_blank" rel="noopener noreferrer" style={{ flex: 1 }}>
                  {t('viewDirections')}
                </a>
                {!a.acknowledged_at ? (
                  <button type="button" className="btn btn-secondary" style={{ flex: 1 }} disabled={busy} onClick={() => acknowledge(a.id)}>
                    {t('acknowledgeSchedule')}
                  </button>
                ) : (
                  <span className="badge badge-green">{t('scheduleAcknowledged')}</span>
                )}
              </div>

              {!isCurrentJob && (
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  style={{ marginTop: 12 }}
                  disabled={busy}
                  onClick={() => runRpc('clock_in', { p_job_id: job.id })}
                >
                  {activeEntry ? t('switchJob') : t('clockIn')}
                </button>
              )}
            </div>
          );
        })
      )}
    </div>
  );
};
