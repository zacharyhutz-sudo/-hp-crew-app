import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../i18n/LanguageContext';
import { todayNY, formatTimeNY } from '../../lib/dates';
import { TimeEntry, CorrectionRequest } from '../../types/database';

export const OverviewPage: React.FC = () => {
  const { lang, t } = useLang();
  const [openEntries, setOpenEntries] = useState<TimeEntry[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRequest[]>([]);
  const [todaysCount, setTodaysCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const today = todayNY();
    Promise.all([
      supabase.from('time_entries').select('*, profiles!employee_id(id, full_name), jobs(id, job_number, title)').eq('status', 'open'),
      supabase.from('correction_requests').select('*, profiles!employee_id(id, full_name)').eq('status', 'open'),
      supabase.from('assignments').select('id', { count: 'exact', head: true }).eq('work_date', today)
    ]).then(([openRes, corrRes, asgnRes]) => {
      setOpenEntries((openRes.data as TimeEntry[]) || []);
      setCorrections((corrRes.data as CorrectionRequest[]) || []);
      setTodaysCount(asgnRes.count || 0);
      setLoading(false);
    });
  }, []);

  if (loading) return <div className="card">{t('loading')}</div>;

  const today = todayNY();
  const clockedInToday = openEntries.filter((e) => e.work_date === today);
  const missingClockOuts = openEntries.filter((e) => e.work_date < today);

  return (
    <div>
      <h2>{t('overviewTitle')} ({today})</h2>
      <div className="row" style={{ marginBottom: 14 }}>
        <div className="card" style={{ flex: 1, minWidth: 150, marginBottom: 0 }}>
          <div className="muted">{t('todaysJobs')}</div>
          <strong style={{ fontSize: 28 }}>{todaysCount}</strong>
        </div>
        <div className="card" style={{ flex: 1, minWidth: 150, marginBottom: 0 }}>
          <div className="muted">{t('clockedInNow')}</div>
          <strong style={{ fontSize: 28, color: '#1D6FA5' }}>{clockedInToday.length}</strong>
        </div>
        <div className="card" style={{ flex: 1, minWidth: 150, marginBottom: 0 }}>
          <div className="muted">{t('missingClockOuts')}</div>
          <strong style={{ fontSize: 28, color: missingClockOuts.length ? '#B91C1C' : '#0F172A' }}>{missingClockOuts.length}</strong>
        </div>
        <div className="card" style={{ flex: 1, minWidth: 150, marginBottom: 0 }}>
          <div className="muted">{t('openCorrections')}</div>
          <strong style={{ fontSize: 28, color: corrections.length ? '#B45309' : '#0F172A' }}>{corrections.length}</strong>
        </div>
      </div>

      {clockedInToday.length > 0 && (
        <div className="card">
          <h3>{t('clockedInNow')}</h3>
          {clockedInToday.map((e) => (
            <p key={e.id} style={{ margin: '6px 0' }}>
              <strong>{e.profiles?.full_name}</strong> — {e.jobs ? `#${e.jobs.job_number} ${e.jobs.title}` : 'General / Unassigned'} ({formatTimeNY(e.clock_in_at, lang)})
            </p>
          ))}
        </div>
      )}

      {missingClockOuts.length > 0 && (
        <div className="card" style={{ borderColor: '#B91C1C' }}>
          <h3>{t('missingClockOuts')}</h3>
          {missingClockOuts.map((e) => (
            <p key={e.id} style={{ margin: '6px 0' }}>
              <strong>{e.profiles?.full_name}</strong> — {e.work_date} ({e.jobs ? `#${e.jobs.job_number} ${e.jobs.title}` : 'General / Unassigned'})
            </p>
          ))}
        </div>
      )}
    </div>
  );
};
