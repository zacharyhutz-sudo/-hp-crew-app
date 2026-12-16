import { useFilter } from '../../lib/viewState';
import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { Job } from '../../types/database';

const ManageHome=React.lazy(()=>import("../../home/ManageHome"));

interface JobFormState {
  job_number: string;
  title: string;
  customer_name: string;
  customer_phone: string;
  address: string;
  billing_address: string;
  contact_info: string;
  access_code: string;
  parking_notes: string;
  scope_summary: string;
  planned_crew_days: string;
  contract_amount: string;
  start_date: string;
  target_end_date: string;
  instructions_en: string;
  instructions_es: string;
  site_ready: boolean;
}

const emptyForm = (): JobFormState => ({
  job_number: '',
  title: '',
  customer_name: '',
  customer_phone: '',
  address: '',
  billing_address: '',
  contact_info: '',
  access_code: '',
  parking_notes: '',
  scope_summary: '',
  planned_crew_days: '',
  contract_amount: '',
  start_date: '',
  target_end_date: '',
  instructions_en: '',
  instructions_es: '',
  site_ready: true
});

function jobToForm(j: Job): JobFormState {
  return {
    job_number: j.job_number || '',
    title: j.title || '',
    customer_name: j.customer_name || '',
    customer_phone: j.customer_phone || '',
    address: j.address || '',
    billing_address: j.billing_address || '',
    contact_info: j.contact_info || '',
    access_code: j.access_code || '',
    parking_notes: j.parking_notes || '',
    scope_summary: j.scope_summary || '',
    planned_crew_days: j.planned_crew_days ? String(j.planned_crew_days) : '',
    contract_amount: j.contract_amount ? String(j.contract_amount) : '',
    start_date: j.start_date || '',
    target_end_date: j.target_end_date || '',
    instructions_en: j.instructions_en || '',
    instructions_es: j.instructions_es || '',
    site_ready: Boolean(j.site_ready)
  };
}

export const JobsPage: React.FC = () => {
  const { profile } = useAuth();
  const { t } = useLang();
  const isApprover = profile?.role === 'approver';

  const [portal,openPortal]=useState<Job|null>(null);
  const [created,setCreated]=useState<Job|null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [search, setSearch] = useFilter('search', '');
  const [statusFilter, setStatusFilter] = useFilter<'active' | 'archived' | 'all'>('statusFilter', 'active');

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState<JobFormState>(emptyForm());

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<JobFormState>(emptyForm());

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('jobs').select('*').order('created_at', { ascending: false });
    setJobs((data as Job[]) || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const toPayload = (f: JobFormState) => {
    const base: Record<string, any> = {
      job_number: f.job_number.trim(),
      title: f.title.trim(),
      customer_name: f.customer_name.trim() || null,
      customer_phone: f.customer_phone.trim() || null,
      address: f.address.trim(),
      billing_address: f.billing_address.trim() || null,
      contact_info: f.contact_info.trim() || null,
      access_code: f.access_code.trim(),
      parking_notes: f.parking_notes.trim() || null,
      scope_summary: f.scope_summary.trim() || null,
      planned_crew_days: f.planned_crew_days ? parseFloat(f.planned_crew_days) : 0,
      start_date: f.start_date || null,
      target_end_date: f.target_end_date || null,
      instructions_en: f.instructions_en.trim() || null,
      instructions_es: f.instructions_es.trim() || null,
      site_ready: f.site_ready
    };
    if (isApprover) {
      base.contract_amount = f.contract_amount ? parseFloat(f.contract_amount) : 0;
    }
    return base;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null); setErr(null);
    const { data,error } = await supabase.from('jobs').insert(toPayload(createForm)).select('*').single();
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setCreateForm(emptyForm());
    setShowCreate(false);
    setMsg('Job created.');setCreated(data);setStatusFilter('active');setSearch('');
    await load();
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    setBusy(true); setMsg(null); setErr(null);
    const { error } = await supabase.from('jobs').update(toPayload(editForm)).eq('id', editingId);
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setEditingId(null);
    setMsg('Job updated.');
    await load();
  };

  const toggleStatus = async (job: Job) => {
    const next = job.status === 'active' ? 'archived' : 'active';
    await supabase.from('jobs').update({ status: next }).eq('id', job.id);
    await load();
  };

  const handleDelete = async (job: Job) => {
    if (!isApprover) return;
    if (!window.confirm(`Permanently delete Job #${job.job_number} (${job.title})? This cannot be undone.`)) return;
    setBusy(true); setMsg(null); setErr(null);
    const { error } = await supabase.from('jobs').delete().eq('id', job.id);
    setBusy(false);
    if (error) {
      if (error.code === '23503' || error.message.toLowerCase().includes('foreign key')) {
        setErr(`Cannot delete #${job.job_number} because it already has logged crew hours or expenses. Use Archive instead to keep payroll history intact.`);
      } else {
        setErr(error.message);
      }
      return;
    }
    if (editingId === job.id) setEditingId(null);
    setMsg(`Deleted Job #${job.job_number}.`);
    await load();
  };

  const renderFormFields = (f: JobFormState, setF: React.Dispatch<React.SetStateAction<JobFormState>>) => (
    <>
      <div className="row">
        <div className="field" style={{ flex: 1 }}>
          <label>{t('jobNumber')}</label>
          <input value={f.job_number} onChange={(e) => setF({ ...f, job_number: e.target.value })} placeholder="1042" required />
        </div>
        <div className="field" style={{ flex: 2 }}>
          <label>{t('jobTitle')}</label>
          <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Master Bath Remodel" required />
        </div>
      </div>

      <div className="row">
        <div className="field" style={{ flex: 1 }}>
          <label>Customer Name</label>
          <input value={f.customer_name} onChange={(e) => setF({ ...f, customer_name: e.target.value })} placeholder="Customer / Homeowner" />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>Customer Phone</label>
          <input type="tel" value={f.customer_phone} onChange={(e) => setF({ ...f, customer_phone: e.target.value })} placeholder="(706) 555-1234" />
        </div>
      </div>

      <div className="field">
        <label>{t('jobAddress')}</label>
        <input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} required />
      </div>

      <div className="field">
        <label>Billing Address (if different)</label>
        <input value={f.billing_address} onChange={(e) => setF({ ...f, billing_address: e.target.value })} />
      </div>

      <div className="row">
        <div className="field" style={{ flex: 1 }}>
          <label>{t('doorCode')}</label>
          <input value={f.access_code} onChange={(e) => setF({ ...f, access_code: e.target.value })} placeholder="Door / gate code" />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>{t('supervisorContact')}</label>
          <input value={f.contact_info} onChange={(e) => setF({ ...f, contact_info: e.target.value })} />
        </div>
      </div>

      <div className="field">
        <label>Parking &amp; Site Access Notes (shown to assigned crew)</label>
        <input value={f.parking_notes} onChange={(e) => setF({ ...f, parking_notes: e.target.value })} placeholder="Park on left side of driveway; dumpster by garage" />
      </div>

      <div className="field">
        <label>Released Scope of Work (shown to assigned crew)</label>
        <textarea value={f.scope_summary} onChange={(e) => setF({ ...f, scope_summary: e.target.value })} placeholder="Demo old tile, install shower pan, waterproof, set 12x24 porcelain..." />
      </div>

      <div className="row">
        <div className="field" style={{ flex: 1 }}>
          <label>Target Start Date</label>
          <input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>Target End Date</label>
          <input type="date" value={f.target_end_date} onChange={(e) => setF({ ...f, target_end_date: e.target.value })} />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>{t('plannedCrewDays')}</label>
          <input type="number" step="0.5" min="0" value={f.planned_crew_days} onChange={(e) => setF({ ...f, planned_crew_days: e.target.value })} placeholder="5" />
        </div>
        {isApprover && (
          <div className="field" style={{ flex: 1 }}>
            <label>Contract ($)</label>
            <input type="number" step="100" min="0" value={f.contract_amount} onChange={(e) => setF({ ...f, contract_amount: e.target.value })} placeholder="18500" />
          </div>
        )}
      </div>

      <div className="field">
        <label>{t('instructionsEn')}</label>
        <textarea value={f.instructions_en} onChange={(e) => setF({ ...f, instructions_en: e.target.value })} />
      </div>

      <div className="field">
        <label>{t('instructionsEs')}</label>
        <textarea value={f.instructions_es} onChange={(e) => setF({ ...f, instructions_es: e.target.value })} />
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <input type="checkbox" checked={f.site_ready} onChange={(e) => setF({ ...f, site_ready: e.target.checked })} style={{ width: 20, height: 20 }} />
        {t('siteReady')}
      </label>
    </>
  );

  const filtered = jobs.filter((j) => {
    if (statusFilter !== 'all' && j.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase().replace(/^#/,'');
    return (
      j.job_number.toLowerCase().includes(q) ||
      j.title.toLowerCase().includes(q) ||
      j.address.toLowerCase().includes(q) || (j.customer_phone||'').includes(q) ||
      (j.customer_name || '').toLowerCase().includes(q)
    );
  });

  if(portal&&isApprover)return <React.Suspense fallback={<div className="card">Loading…</div>}>
    <ManageHome key={portal.id} job={portal} back={()=>{openPortal(null);setCreated(null);setMsg(null);window.scrollTo(0,0)}}/>
  </React.Suspense>;
  return (
    <div>
      {/* Header Controls: Search + Status Filter + Collapsible + New Job */}
      <div className="card">
        <div className="row between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>{t('jobsTitle')} ({filtered.length})</h2>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setShowCreate((v) => !v); setEditingId(null); }}>
            {showCreate ? t('close') : `+ ${t('newJob')}`}
          </button>
        </div>

        <div className="sub-tabs" style={{ marginBottom: 12 }}>
          <button type="button" className={`sub-tab-btn ${statusFilter === 'active' ? 'active' : ''}`} onClick={() => setStatusFilter('active')}>Active</button>
          <button type="button" className={`sub-tab-btn ${statusFilter === 'archived' ? 'active' : ''}`} onClick={() => setStatusFilter('archived')}>Archived</button>
          <button type="button" className={`sub-tab-btn ${statusFilter === 'all' ? 'active' : ''}`} onClick={() => setStatusFilter('all')}>All</button>
        </div>

        <div className="field" style={{ marginBottom: 0 }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            type="search" aria-label="Search jobs, addresses or customer phones" placeholder="Job #, name, address or phone"
          />
        </div>
      </div>

      {msg && <div className="alert alert-ok">{msg}</div>}
      {err && <div className="alert alert-error">{err}</div>}

      {created&&isApprover&&msg==='Job created.'&&<button className="btn btn-primary btn-block batch" onClick={()=>openPortal(created)}>Invite homeowner →</button>}
      {/* Collapsible New Job Card */}
      {showCreate && (
        <div className="card view-animate" style={{ borderColor: '#4B9CD3' }}>
          <h3>{t('newJob')}</h3>
          <form onSubmit={handleCreate}>
            {renderFormFields(createForm, setCreateForm)}
            <div className="action-row">
              <button type="submit" className="btn btn-primary" disabled={busy}>{t('save')}</button>
              <button type="button" className="btn btn-secondary" onClick={() => setShowCreate(false)}>{t('cancel')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Jobs List with Inline Edit & Safe Delete */}
      {filtered.map((j) => {
        const isEditing = editingId === j.id;
        return (
          <div className="card" key={j.id} style={isEditing ? { borderColor: '#1D6FA5', borderWidth: 2 } : undefined}>
            {isEditing ? (
              <form onSubmit={handleSaveEdit} className="view-animate">
                <h3>Edit #{j.job_number} — {j.title}</h3>
                {renderFormFields(editForm, setEditForm)}
                <div className="action-row">
                  <button type="submit" className="btn btn-primary" disabled={busy}>{t('save')}</button>
                  <button type="button" className="btn btn-secondary" onClick={() => setEditingId(null)}>{t('cancel')}</button>
                  {isApprover && (
                    <button type="button" className="btn btn-danger" disabled={busy} onClick={() => handleDelete(j)}>Delete Job</button>
                  )}
                </div>
              </form>
            ) : (
              <>
                <div className="row between">
                  <div>
                    <strong className="mono">#{j.job_number}</strong> — <strong>{j.title}</strong>{' '}
                    <span className={`badge ${j.site_ready ? 'badge-green' : 'badge-warn'}`}>
                      {j.site_ready ? t('siteReady') : t('siteNotReady')}
                    </span>
                    {j.status === 'archived' && <span className="badge badge-gray" style={{ marginLeft: 6 }}>Archived</span>}
                  </div>
                </div>

                <div className="muted" style={{ marginTop: 6 }}>
                  {j.address}

                  {j.planned_crew_days ? ` · ${j.planned_crew_days}d planned` : ''}
                  {isApprover && j.contract_amount ? ` · $${Number(j.contract_amount).toLocaleString()}` : ''}
                </div>

                {isApprover&&<button className="btn btn-secondary btn-sm" style={{marginTop:12,color:'var(--primary)'}} onClick={()=>{openPortal(j);window.scrollTo(0,0)}}>Customer portal →</button>}
                <details className="fold job-details"><summary>Job details &amp; actions</summary>
                {j.access_code&&<p>{t('doorCode')} · {j.access_code}</p>}
                <div className="row">
                  {j.address&&j.address!==j.title&&<a className="btn btn-secondary" href={'https://maps.google.com/?q='+encodeURIComponent(j.address)} target="_blank" rel="noreferrer">{t('viewDirections')}</a>}
                </div>
                {(j.customer_name || j.customer_phone) && (
                  <div className="muted" style={{ marginTop: 4 }}>
                    Customer: <strong>{j.customer_name || '—'}</strong>
                    {j.customer_phone && (
                      <> · <a href={`tel:${j.customer_phone}`} style={{ color: '#1D6FA5', fontWeight: 600 }}>{j.customer_phone}</a></>
                    )}
                  </div>
                )}

                {(j.start_date || j.target_end_date) && (
                  <div className="muted" style={{ marginTop: 4 }}>
                    Window: {j.start_date || '?'} → {j.target_end_date || '?'}
                  </div>
                )}

                {j.parking_notes && (
                  <div className="muted" style={{ marginTop: 4 }}><strong>Parking/Access:</strong> {j.parking_notes}</div>
                )}

                {j.scope_summary && (
                  <p style={{ margin: '8px 0 4px', fontSize: 14.5 }}><strong>Scope:</strong> {j.scope_summary}</p>
                )}

                <div className="row" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setShowCreate(false);
                      setEditingId(j.id);
                      setEditForm(jobToForm(j));
                      setMsg(null);
                      setErr(null);
                    }}
                  >
                    Edit
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleStatus(j)}>
                    {j.status === 'active' ? t('archiveJob') : t('activateJob')}
                  </button>
                  {isApprover && (
                    <button type="button" className="btn btn-secondary btn-sm" style={{ color: '#B91C1C', borderColor: '#FCA5A5' }} onClick={() => handleDelete(j)}>
                      Delete
                    </button>
                  )}
                </div>
                </details>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
};
