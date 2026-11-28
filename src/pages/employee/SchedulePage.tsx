import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { Assignment } from '../../types/database';
import { todayNY, formatShortDate } from '../../lib/dates';

export const SchedulePage: React.FC = () => {
  const { profile } = useAuth();
  const { lang, t } = useLang();
  const [items, setItems] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile) return;
    supabase
      .from('assignments')
      .select('*, jobs(*)')
      .eq('employee_id', profile.id)
      .gte('work_date', todayNY())
      .order('work_date', { ascending: true })
      .then(({ data }) => {
        setItems((data as Assignment[]) || []);
        setLoading(false);
      });
  }, [profile]);

  if (loading) return <div className="card">{t('loading')}</div>;

  return (
    <div>
      <h2 style={{ margin: '0 0 12px' }}>{t('upcomingSchedule')}</h2>
      {items.length === 0 ? (
        <div className="card">
          <h3>{t('noJobAssigned')}</h3>
          <p className="muted">{t('noUpcomingJobs')}</p>
        </div>
      ) : (
        items.map((a) => {
          const job = a.jobs;
          const instructions =
            lang === 'es'
              ? job?.instructions_es || job?.instructions_en
              : job?.instructions_en || job?.instructions_es;
          return (
            <div className="card" key={a.id}>
              <div className="row between">
                <strong>{formatShortDate(a.work_date, lang)}</strong>
                <span className="mono muted">#{job?.job_number}</span>
              </div>
              <h3 style={{ marginTop: 6 }}>{job?.title}</h3>
              <p style={{ margin: '4px 0' }}>{job?.address}</p>
              {(a.start_time || a.end_time) && (
                <p className="muted">{a.start_time || ''} {a.end_time ? `– ${a.end_time}` : ''}</p>
              )}
              {instructions && <p style={{ marginTop: 8 }}>{instructions}</p>}
            </div>
          );
        })
      )}
    </div>
  );
};
