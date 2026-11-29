import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../i18n/LanguageContext';
import { TimeEntry, CorrectionRequest } from '../../types/database';
import { todayNY, getPayWeekRange, shiftDate, formatShortDate, formatTimeNY, computeNetHours } from '../../lib/dates';

export const TimeReviewPage: React.FC = () => {
  const { lang, t } = useLang();
  const [anchorDate, setAnchorDate] = useState(todayNY());
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRequest[]>([]);
  const range = getPayWeekRange(anchorDate);

  const load = useCallback(async () => {
    const [eRes, cRes] = await Promise.all([
      supabase
        .from('time_entries')
        .select('*, profiles!employee_id(id, full_name), jobs(id, job_number, title), time_breaks(*)')
        .gte('work_date', range.start)
        .lte('work_date', range.end)
        .order('work_date', { ascending: false }),
      supabase
        .from('correction_requests')
        .select('*, profiles!employee_id(id, full_name)')
        .eq('status', 'open')
    ]);
    setEntries((eRes.data as TimeEntry[]) || []);
    setCorrections((cRes.data as CorrectionRequest[]) || []);
  }, [range.start, range.end]);

  useEffect(() => { load(); }, [load]);

  const approve = async (id: string) => {
    await supabase.rpc('approve_time_entry', { p_entry_id: id });
    await load();
  };

  const reopen = async (id: string) => {
    const reason = window.prompt(t('auditReasonPrompt'));
    if (!reason?.trim()) return;
    await supabase.rpc('reopen_time_entry', { p_entry_id: id, p_reason: reason.trim() });
    await load();
  };

  const resolveCorrection = async (id: string) => {
    await supabase.from('correction_requests').update({ status: 'resolved', resolved_at: new Date().toISOString() }).eq('id', id);
    await load();
  };

  return (
    <div>
      <div className="card">
        <div className="row between">
          <div>
            <div className="muted">{t('payWeek')}</div>
            <strong>{formatShortDate(range.start, lang)} – {formatShortDate(range.end, lang)}</strong>
          </div>
          <div className="row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAnchorDate(shiftDate(anchorDate, -7))}>←</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAnchorDate(shiftDate(anchorDate, 7))}>→</button>
          </div>
        </div>
      </div>

      {corrections.length > 0 && (
        <div className="card" style={{ borderColor: '#B45309' }}>
          <h3>{t('openCorrections')}</h3>
          {corrections.map((c) => (
            <div key={c.id} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid #E2E8F0' }}>
              <div>
                <strong>{c.profiles?.full_name}</strong>: {c.reason}
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => resolveCorrection(c.id)}>✓</button>
            </div>
          ))}
        </div>
      )}

      <div className="card table-scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Date</th>
              <th>Worker</th>
              <th>Job</th>
              <th>In / Out</th>
              <th>Hours</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td>{formatShortDate(e.work_date, lang)}</td>
                <td><strong>{e.profiles?.full_name}</strong></td>
                <td>{e.jobs ? `#${e.jobs.job_number} ${e.jobs.title}` : 'General / Unassigned'}</td>
                <td>{formatTimeNY(e.clock_in_at, lang)} – {formatTimeNY(e.clock_out_at, lang)}</td>
                <td><strong>{computeNetHours(e).toFixed(2)}</strong></td>
                <td>
                  <span className={`badge ${e.status === 'approved' ? 'badge-green' : 'badge-warn'}`}>
                    {e.status === 'approved' ? t('statusApproved') : t('statusPending')}
                  </span>
                </td>
                <td>
                  {e.status === 'approved' ? (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => reopen(e.id)}>
                      {t('reopenEntry')}
                    </button>
                  ) : (
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => approve(e.id)}>
                      {t('approveEntry')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
