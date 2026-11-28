import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../i18n/LanguageContext';
import { Job } from '../../types/database';

export const JobsPage: React.FC = () => {
  const { t } = useLang();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobNumber, setJobNumber] = useState('');
  const [title, setTitle] = useState('');
  const [address, setAddress] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [plannedDays, setPlannedDays] = useState('');
  const [instructionsEn, setInstructionsEn] = useState('');
  const [instructionsEs, setInstructionsEs] = useState('');
  const [siteReady, setSiteReady] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('jobs').select('*').order('created_at', { ascending: false });
    setJobs((data as Job[]) || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const createJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const { error } = await supabase.from('jobs').insert({
      job_number: jobNumber.trim(),
      title: title.trim(),
      address: address.trim(),
      contact_info: contactInfo.trim() || null,
      access_code: accessCode.trim(),
      planned_crew_days: plannedDays ? parseFloat(plannedDays) : 0,
      instructions_en: instructionsEn.trim() || null,
      instructions_es: instructionsEs.trim() || null,
      site_ready: siteReady
    });
    if (error) { setMsg(error.message); return; }
    setJobNumber(''); setTitle(''); setAddress(''); setContactInfo('');
    setAccessCode(''); setPlannedDays(''); setInstructionsEn(''); setInstructionsEs('');
    await load();
  };

  const toggleStatus = async (job: Job) => {
    const next = job.status === 'active' ? 'archived' : 'active';
    await supabase.from('jobs').update({ status: next }).eq('id', job.id);
    await load();
  };

  return (
    <div>
      <div className="card">
        <h3>{t('newJob')}</h3>
        {msg && <div className="alert alert-error">{msg}</div>}
        <form onSubmit={createJob}>
          <div className="row">
            <div className="field" style={{ flex: 1, minWidth: 140 }}>
              <label>{t('jobNumber')}</label>
              <input value={jobNumber} onChange={(e) => setJobNumber(e.target.value)} placeholder="1042" required />
            </div>
            <div className="field" style={{ flex: 2, minWidth: 200 }}>
              <label>{t('jobTitle')}</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bathroom Remodel" required />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 120 }}>
              <label>{t('plannedCrewDays')}</label>
              <input type="number" step="0.5" min="0" value={plannedDays} onChange={(e) => setPlannedDays(e.target.value)} placeholder="5" />
            </div>
          </div>
          <div className="field">
            <label>{t('jobAddress')}</label>
            <input value={address} onChange={(e) => setAddress(e.target.value)} required />
          </div>
          <div className="row">
            <div className="field" style={{ flex: 1, minWidth: 140 }}>
              <label>{t('doorCode')}</label>
              <input value={accessCode} onChange={(e) => setAccessCode(e.target.value)} placeholder="Door / gate code" />
            </div>
            <div className="field" style={{ flex: 2, minWidth: 200 }}>
              <label>{t('supervisorContact')}</label>
              <input value={contactInfo} onChange={(e) => setContactInfo(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label>{t('instructionsEn')}</label>
            <textarea value={instructionsEn} onChange={(e) => setInstructionsEn(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('instructionsEs')}</label>
            <textarea value={instructionsEs} onChange={(e) => setInstructionsEs(e.target.value)} />
          </div>
          <div className="row between">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={siteReady} onChange={(e) => setSiteReady(e.target.checked)} style={{ width: 20, height: 20 }} />
              {t('siteReady')}
            </label>
            <button type="submit" className="btn btn-primary">{t('save')}</button>
          </div>
        </form>
      </div>

      {jobs.map((j) => (
        <div className="card" key={j.id}>
          <div className="row between">
            <div>
              <strong className="mono">#{j.job_number}</strong> — <strong>{j.title}</strong>
              <div className="muted">
                {j.address} {j.access_code ? `· ${t('doorCode')}: ${j.access_code}` : ''} {j.planned_crew_days ? `· ${j.planned_crew_days}d` : ''}
              </div>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleStatus(j)}>
              {j.status === 'active' ? t('archiveJob') : t('activateJob')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
