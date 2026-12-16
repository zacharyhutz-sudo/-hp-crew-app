import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../i18n/LanguageContext';
import { Job, JobMaterial, DailyReport, TimeEntry } from '../../types/database';
import { computeNetHours } from '../../lib/dates';
import { getSignedOpsUrl } from '../../lib/storage';

export const JobProgressPage: React.FC = () => {
  const { t } = useLang();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [materials, setMaterials] = useState<JobMaterial[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);

  // Add Material form
  const [matJobId, setMatJobId] = useState('');
  const [phaseName, setPhaseName] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [suppliedBy, setSuppliedBy] = useState<'hp' | 'customer' | 'subcontractor'>('hp');
  const [reqDate, setReqDate] = useState('');

  const load = useCallback(async () => {
    const [jRes, eRes, mRes, rRes] = await Promise.all([
      supabase.from('jobs').select('*').eq('status', 'active').order('job_number'),
      supabase.from('time_entries').select('id, job_id, clock_in_at, clock_out_at, status, time_breaks(*)'),
      supabase.from('job_materials').select('*, jobs(id, job_number, title)').order('required_by_date', { ascending: true }),
      supabase.from('daily_reports').select('*, jobs(id, job_number, title), profiles!author_id(id, full_name)').order('report_date', { ascending: false }).limit(25)
    ]);
    setJobs((jRes.data as Job[]) || []);
    setEntries((eRes.data as TimeEntry[]) || []);
    setMaterials((mRes.data as JobMaterial[]) || []);
    setReports((rRes.data as DailyReport[]) || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const actualDaysByJob = new Map<string, number>();
  for (const e of entries) {
    if (!e.job_id) continue;
    const hrs = computeNetHours(e);
    actualDaysByJob.set(e.job_id, (actualDaysByJob.get(e.job_id) || 0) + hrs / 8);
  }

  const addMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matJobId || !phaseName.trim() || !itemDesc.trim()) return;
    await supabase.from('job_materials').insert({
      job_id: matJobId,
      phase_name: phaseName.trim(),
      item_description: itemDesc.trim(),
      supplied_by: suppliedBy,
      required_by_date: reqDate || null
    });
    setPhaseName(''); setItemDesc(''); setReqDate('');
    await load();
  };

  const updateMatStatus = async (id: string, status: JobMaterial['status']) => {
    await supabase.from('job_materials').update({ status }).eq('id', id);
    await load();
  };

  const openPhoto = async (path: string) => {
    const url = await getSignedOpsUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div>
      {/* Planned vs Actual Crew Days */}
      <div className="card">
        <h3>{t('plannedCrewDays')} vs. {t('actualCrewDays')}</h3>
        {jobs.map((j) => {
          const planned = Number(j.planned_crew_days || 0);
          const actual = Math.round((actualDaysByJob.get(j.id) || 0) * 10) / 10;
          const over = planned > 0 && actual > planned;
          return (
            <div key={j.id} className="metric-line">
              <div><strong>#{j.job_number}</strong> {j.title}</div>
              <div>
                <span className={`badge ${over ? 'badge-red' : 'badge-green'}`}>
                  {actual} days · {planned?planned+' planned':'No target set'}
                </span>
                {planned>0&&<progress className={over?'over':''} value={Math.min(actual,planned)} max={planned}/>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Next-Phase Materials */}
      <div className="card">
        <h3>{t('materialsTitle')}</h3>
        <form onSubmit={addMaterial} style={{ marginBottom: 14 }}>
          <div className="row">
            <div className="field" style={{ flex: 1, minWidth: 160 }}>
              <label>{t('navJobs')}</label>
              <select value={matJobId} onChange={(e) => setMatJobId(e.target.value)} required>
                <option value="">--</option>
                {jobs.map((j) => <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 140 }}>
              <label>{t('phaseName')}</label>
              <input value={phaseName} onChange={(e) => setPhaseName(e.target.value)} placeholder="Tile / Trim" required />
            </div>
          </div>
          <div className="field">
            <label>{t('itemDescription')}</label>
            <input value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} required />
          </div>
          <div className="row">
            <div className="field" style={{ flex: 1 }}>
              <label>{t('suppliedBy')}</label>
              <select value={suppliedBy} onChange={(e) => setSuppliedBy(e.target.value as any)}>
                <option value="hp">HP Home Improvements</option>
                <option value="customer">Customer</option>
                <option value="subcontractor">Subcontractor</option>
              </select>
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>{t('requiredBy')}</label>
              <input type="date" value={reqDate} onChange={(e) => setReqDate(e.target.value)} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary">{t('addMaterial')}</button>
        </form>

        {materials.map((m) => (
          <div key={m.id} className="row between" style={{ padding: '8px 0', borderTop: '1px solid #E2E8F0' }}>
            <div>
              <strong>#{m.jobs?.job_number}</strong> [{m.phase_name}] {m.item_description}
              <div className="muted">By: {m.supplied_by} {m.required_by_date ? `· Need by ${m.required_by_date}` : ''}</div>
            </div>
            <select value={m.status} onChange={(e) => updateMatStatus(m.id, e.target.value as any)} style={{ minHeight: 36, borderRadius: 8, padding: '4px 8px' }}>
              <option value="needed">Needed</option>
              <option value="ordered">Ordered</option>
              <option value="arrived">Arrived</option>
            </select>
          </div>
        ))}
      </div>

      {/* Field Daily Reports & Photos */}
      <div className="card">
        <h3>{t('dailyReportTitle')}</h3>
        {reports.map((r) => (
          <div key={r.id} style={{ padding: '10px 0', borderTop: '1px solid #E2E8F0' }}>
            <div className="row between">
              <strong>#{r.jobs?.job_number} {r.jobs?.title}</strong>
              <span className="muted">{r.report_date} · {r.profiles?.full_name}</span>
            </div>
            <p style={{ margin: '6px 0' }}>{r.completed_work}</p>
            {r.blockers && <p className="muted"><strong>Blockers:</strong> {r.blockers}</p>}
            {r.next_trade_needs && <p className="muted"><strong>Next trade:</strong> {r.next_trade_needs}</p>}
            {r.photo_paths?.length > 0 && (
              <div className="row" style={{ marginTop: 6 }}>
                {r.photo_paths.map((p, idx) => (
                  <button key={p} type="button" className="btn btn-secondary btn-sm" onClick={() => openPhoto(p)}>
                    Photo {idx + 1}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
