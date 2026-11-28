import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { TimeEntry } from '../../types/database';
import { todayNY, getPayWeekRange, shiftDate, formatShortDate, formatTimeNY, computeNetHours, computeBreakMinutes } from '../../lib/dates';

export const MyHoursPage: React.FC = () => {
  const { profile } = useAuth();
  const { lang, t } = useLang();
  const [anchorDate, setAnchorDate] = useState(todayNY());
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const range = getPayWeekRange(anchorDate);

  const load = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    const { data } = await supabase
      .from('time_entries')
      .select('*, jobs(id, job_number, title), time_breaks(*)')
      .eq('employee_id', profile.id)
      .gte('work_date', range.start)
      .lte('work_date', range.end)
      .order('clock_in_at', { ascending: false });
    setEntries((data as TimeEntry[]) || []);
    setLoading(false);
  }, [profile, range.start, range.end]);

  useEffect(() => {
    load();
  }, [load]);

  const totalHours = entries.reduce((sum, e) => sum + computeNetHours(e), 0);

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !correctingId || !reason.trim()) return;
    const { error } = await supabase.from('correction_requests').insert({
      time_entry_id: correctingId,
      employee_id: profile.id,
      reason: reason.trim()
    });
    if (!error) {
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
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAnchorDate(shiftDate(anchorDate, -7))}>
            ← {t('prevWeek')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAnchorDate(shiftDate(anchorDate, 7))}>
            {t('nextWeek')} →
          </button>
        </div>
      </div>

      {notice && <div className="alert alert-ok">{notice}</div>}

      {loading ? (
        <div className="card">{t('loading')}</div>
      ) : (
        entries.map((entry) => {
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
            <div className="card" key={entry.id}>
              <div className="row between">
                <strong>{formatShortDate(entry.work_date, lang)}</strong>
                <span className={`badge ${statusClass}`}>{statusText}</span>
              </div>
              <p style={{ margin: '6px 0 4px' }}>
                #{entry.jobs?.job_number} {entry.jobs?.title}
              </p>
              <p className="muted">
                {formatTimeNY(entry.clock_in_at, lang)} – {formatTimeNY(entry.clock_out_at, lang)}
                {breakMins > 0 ? ` · ${breakMins}m ${t('breakShort')}` : ''} · <strong>{hrs.toFixed(2)} {t('hoursShort')}</strong>
              </p>

              {entry.status !== 'approved' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 8 }}
                  onClick={() => setCorrectingId(entry.id)}
                >
                  {t('requestCorrection')}
                </button>
              )}

              {correctingId === entry.id && (
                <form onSubmit={submitCorrection} style={{ marginTop: 12 }}>
                  <div className="field">
                    <label>{t('correctionReason')}</label>
                    <textarea value={reason} onChange={(e) => setReason(e.target.value)} required />
                  </div>
                  <div className="row">
                    <button type="submit" className="btn btn-primary btn-sm">{t('submitCorrection')}</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCorrectingId(null)}>{t('cancel')}</button>
                  </div>
                </form>
              )}
            </div>
          );
        })
      )}
    </div>
  );
};
