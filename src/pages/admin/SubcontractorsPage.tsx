import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../i18n/LanguageContext';
import { Subcontractor, SubcontractorCertificate, WorkOrder, Job } from '../../types/database';
import { todayNY, shiftDate } from '../../lib/dates';
import { uploadOpsFile, getSignedOpsUrl } from '../../lib/storage';

function certStatus(certs: SubcontractorCertificate[] = [], type: 'workers_comp' | 'general_liability') {
  const matching = certs
    .filter((c) => c.cert_type === type)
    .sort((a, b) => b.expires_at.localeCompare(a.expires_at));
  if (matching.length === 0) return { state: 'missing' as const, latest: null };
  const latest = matching[0];
  const today = todayNY();
  const soon = shiftDate(today, 30);
  if (latest.expires_at < today) return { state: 'expired' as const, latest };
  if (latest.expires_at <= soon) return { state: 'expiring' as const, latest };
  return { state: 'valid' as const, latest };
}

export const SubcontractorsPage: React.FC = () => {
  type Link={contact:string;company:string|null;trade:string;job_number:string;title:string};
  const [links,setLinks]=useState<Link[]>([]);
  const [historyError,setHistoryError]=useState(false);
  const [search,find]=useState('');
  const [filter,byTrade]=useState('');
  useEffect(()=>{supabase.rpc('crew_trade_history').then(({data,error})=>{
    setHistoryError(!!error);setLinks(data||[]);
  });},[]);
  const matches=(trade:string,...values:(string|null|undefined)[])=>
    (!filter||trade===filter)&&[trade,...values].join(' ').toLowerCase().includes(search.toLowerCase().trim());
  const { t } = useLang();
  const [subs, setSubs] = useState<Subcontractor[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  // Add Sub form
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [trade, setTrade] = useState('');
  const [phone, setPhone] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('Net 15');
  const [rateNotes, setRateNotes] = useState('');
  const [w9File, setW9File] = useState<File | null>(null);

  // Add Cert form
  const [certSubId, setCertSubId] = useState('');
  const [certType, setCertType] = useState<'workers_comp' | 'general_liability'>('general_liability');
  const [carrier, setCarrier] = useState('');
  const [limits, setLimits] = useState('');
  const [endorsements, setEndorsements] = useState('');
  const [effDate, setEffDate] = useState(todayNY());
  const [expDate, setExpDate] = useState('');
  const [certFile, setCertFile] = useState<File | null>(null);

  // Add Work Order form
  const [woJobId, setWoJobId] = useState('');
  const [woSubId, setWoSubId] = useState('');
  const [woScope, setWoScope] = useState('');
  const [woAmount, setWoAmount] = useState('');
  const [woDate, setWoDate] = useState(todayNY());

  const load = useCallback(async () => {
    const [sRes, jRes, wRes] = await Promise.all([
      supabase.from('subcontractors').select('*, subcontractor_certificates(*)').order('company_name'),
      supabase.from('jobs').select('*').eq('status', 'active').order('job_number'),
      supabase.from('work_orders').select('*, jobs(id, job_number, title), subcontractors(id, company_name, trade)').order('created_at', { ascending: false })
    ]);
    setSubs((sRes.data as Subcontractor[]) || []);
    setJobs((jRes.data as Job[]) || []);
    setWorkOrders((wRes.data as WorkOrder[]) || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const addSub = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    let w9Path: string | null = null;
    if (w9File) w9Path = await uploadOpsFile('subcontractors/w9', w9File);
    const { error } = await supabase.from('subcontractors').insert({
      company_name: companyName.trim(),
      contact_name: contactName.trim() || null,
      trade: trade.trim(),
      phone: phone.trim() || null,
      payment_terms: paymentTerms.trim() || null,
      rate_notes: rateNotes.trim() || null,
      w9_path: w9Path
    });
    if (error) { setMsg(error.message); return; }
    setCompanyName(''); setContactName(''); setTrade(''); setPhone(''); setRateNotes(''); setW9File(null);
    await load();
  };

  const addCert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!certSubId || !expDate) return;
    let filePath: string | null = null;
    if (certFile) filePath = await uploadOpsFile(`subcontractors/certs/${certSubId}`, certFile);
    const { error } = await supabase.from('subcontractor_certificates').insert({
      subcontractor_id: certSubId,
      cert_type: certType,
      carrier: carrier.trim(),
      coverage_limits: limits.trim() || null,
      endorsements: endorsements.trim() || null,
      effective_date: effDate,
      expires_at: expDate,
      file_path: filePath
    });
    if (error) { setMsg(error.message); return; }
    setCarrier(''); setLimits(''); setEndorsements(''); setExpDate(''); setCertFile(null);
    await load();
  };

  const selectedWoSub = subs.find((s) => s.id === woSubId);
  const woSubWc = selectedWoSub ? certStatus(selectedWoSub.subcontractor_certificates, 'workers_comp') : null;
  const woSubGl = selectedWoSub ? certStatus(selectedWoSub.subcontractor_certificates, 'general_liability') : null;
  const woNonCompliant = Boolean(
    selectedWoSub && (woSubWc?.state === 'missing' || woSubWc?.state === 'expired' || woSubGl?.state === 'missing' || woSubGl?.state === 'expired')
  );

  const addWorkOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!woJobId || !woSubId || !woScope.trim()) return;
    const { error } = await supabase.from('work_orders').insert({
      job_id: woJobId,
      subcontractor_id: woSubId,
      scope: woScope.trim(),
      agreed_amount: woAmount ? parseFloat(woAmount) : null,
      scheduled_date: woDate || null,
      status: 'accepted'
    });
    if (error) { setMsg(error.message); return; }
    setWoScope(''); setWoAmount('');
    await load();
  };

  const updateWoStatus = async (id: string, status: WorkOrder['status']) => {
    await supabase.from('work_orders').update({ status }).eq('id', id);
    await load();
  };

  const openFile = async (path: string | null) => {
    const url = await getSignedOpsUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  const renderBadge = (state: 'valid' | 'expiring' | 'expired' | 'missing', exp?: string) => {
    const cls = state === 'valid' ? 'badge-green' : state === 'expiring' ? 'badge-warn' : 'badge-red';
    const label = state === 'valid' ? t('certValid') : state === 'expiring' ? t('certExpiring') : state === 'expired' ? t('certExpired') : t('certMissing');
    return <span className={`badge ${cls}`}>{label}{exp ? ` (${exp})` : ''}</span>;
  };

  return (
    <div>
      <h2>{t('subsTitle')}</h2>
      {msg && <div className="alert alert-error">{msg}</div>}

      <div className="finder">
        <input type="search" aria-label="Search directory" placeholder="Name, company, phone or job" value={search} onChange={e=>find(e.target.value)}/>
        <select aria-label="Trade" value={filter} onChange={e=>byTrade(e.target.value)}><option value="">All trades</option>
          {Array.from(new Set([...subs,...links].map(x=>x.trade))).sort().map(x=><option key={x}>{x}</option>)}</select>
      </div>
      {subs.filter(s=>matches(s.trade,s.company_name,s.contact_name,s.phone)).map((s) => {
        const wc = certStatus(s.subcontractor_certificates, 'workers_comp');
        const gl = certStatus(s.subcontractor_certificates, 'general_liability');
        return (
          <div className="card" key={s.id}>
            <div className="row between">
              <div>
                <strong>{s.company_name}</strong> · <span className="muted">{s.trade}</span>
                <div className="muted">{s.contact_name || ''} {s.phone ? `· ${s.phone}` : ''} {s.payment_terms ? `· ${s.payment_terms}` : ''}</div>
                {s.rate_notes && <div className="muted">{s.rate_notes}</div>}
              </div>
              {s.w9_path && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openFile(s.w9_path)}>W-9</button>
              )}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <span>{t('workersComp')}: {renderBadge(wc.state, wc.latest?.expires_at)}</span>
              <span>{t('generalLiability')}: {renderBadge(gl.state, gl.latest?.expires_at)}</span>
            </div>
          </div>
        );
      })}

      <details className="card fold" open={!!search||!!filter}>
        <summary>Project history · {links.filter(x=>matches(x.trade,x.contact,x.company,x.title,'#'+x.job_number)).length}</summary>
        {historyError?<p role="alert">History unavailable.</p>:<p className="muted">Historical relationships only. No active work orders are created.</p>}
        {Array.from(new Set(links.map(x=>x.contact))).map(contact=>{
          const records=links.filter(x=>x.contact===contact&&matches(x.trade,x.contact,x.company,x.title,'#'+x.job_number));
          if(!records.length)return null;
          return <details className="fold metric-line" key={contact}>
            <summary>{contact} · {records[0].trade} ({records.length})</summary>
            {records[0].company&&<p>{records[0].company}</p>}
            {records.map(x=><p className="muted" key={x.job_number}>#{x.job_number} · {x.title}</p>)}
          </details>
        })}
      </details>
      {/* Add Subcontractor */}
      <details className="card fold"><summary>{t('addSub')}</summary>
        <form onSubmit={addSub}>
          <div className="row">
            <div className="field" style={{ flex: 2, minWidth: 160 }}>
              <label>{t('companyName')}</label>
              <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} required />
            </div>
            <div className="field" style={{ flex: 1, minWidth: 140 }}>
              <label>{t('trade')}</label>
              <input value={trade} onChange={(e) => setTrade(e.target.value)} placeholder="Plumbing / Tile" required />
            </div>
          </div>
          <div className="row">
            <div className="field" style={{ flex: 1 }}>
              <label>Contact</label>
              <input value={contactName} onChange={(e) => setContactName(e.target.value)} />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>Phone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>{t('paymentTerms')}</label>
              <input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label>{t('rateNotes')}</label>
            <input value={rateNotes} onChange={(e) => setRateNotes(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('w9Upload')}</label>
            <input type="file" accept="application/pdf,image/*" onChange={(e) => setW9File(e.target.files?.[0] || null)} />
          </div>
          <button type="submit" className="btn btn-primary">{t('addSub')}</button>
        </form></details>

      {/* Add WC / GL Certificate */}
      <details className="card fold"><summary>{t('addCert')}</summary>
        <form onSubmit={addCert}>
          <div className="row">
            <div className="field" style={{ flex: 1, minWidth: 160 }}>
              <label>{t('companyName')}</label>
              <select value={certSubId} onChange={(e) => setCertSubId(e.target.value)} required>
                <option value="">--</option>
                {subs.map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 160 }}>
              <label>Type</label>
              <select value={certType} onChange={(e) => setCertType(e.target.value as any)}>
                <option value="general_liability">{t('generalLiability')}</option>
                <option value="workers_comp">{t('workersComp')}</option>
              </select>
            </div>
          </div>
          <div className="row">
            <div className="field" style={{ flex: 1 }}>
              <label>{t('carrier')}</label>
              <input value={carrier} onChange={(e) => setCarrier(e.target.value)} required />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>{t('limits')}</label>
              <input value={limits} onChange={(e) => setLimits(e.target.value)} placeholder="$1M / $2M" />
            </div>
          </div>
          <div className="row">
            <div className="field" style={{ flex: 1 }}>
              <label>{t('effectiveDate')}</label>
              <input type="date" value={effDate} onChange={(e) => setEffDate(e.target.value)} required />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>{t('expiresAt')}</label>
              <input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} required />
            </div>
          </div>
          <div className="field">
            <label>{t('endorsements')}</label>
            <input value={endorsements} onChange={(e) => setEndorsements(e.target.value)} placeholder="Additional Insured, Waiver of Subrogation" />
          </div>
          <div className="field">
            <label>Certificate PDF / Photo</label>
            <input type="file" accept="application/pdf,image/*" onChange={(e) => setCertFile(e.target.files?.[0] || null)} />
          </div>
          <button type="submit" className="btn btn-primary">{t('addCert')}</button>
        </form></details>

      {/* Work Orders with Hard Compliance Flag */}
      <div className="card">
        <h3>{t('workOrdersTitle')}</h3>
        <details className="fold"><summary>New work order</summary>
        <form onSubmit={addWorkOrder} style={{ marginBottom: 16 }}>
          <div className="row">
            <div className="field" style={{ flex: 1, minWidth: 160 }}>
              <label>{t('navJobs')}</label>
              <select value={woJobId} onChange={(e) => setWoJobId(e.target.value)} required>
                <option value="">--</option>
                {jobs.map((j) => <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 160 }}>
              <label>{t('companyName')}</label>
              <select value={woSubId} onChange={(e) => setWoSubId(e.target.value)} required>
                <option value="">--</option>
                {subs.map((s) => <option key={s.id} value={s.id}>{s.company_name} ({s.trade})</option>)}
              </select>
            </div>
          </div>
          {woNonCompliant && <div className="alert alert-error">{t('complianceWarning')}</div>}
          <div className="field">
            <label>{t('scope')}</label>
            <input value={woScope} onChange={(e) => setWoScope(e.target.value)} required />
          </div>
          <div className="row">
            <div className="field" style={{ flex: 1 }}>
              <label>{t('agreedAmount')}</label>
              <input type="number" step="0.01" value={woAmount} onChange={(e) => setWoAmount(e.target.value)} />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>{t('scheduledDate')}</label>
              <input type="date" value={woDate} onChange={(e) => setWoDate(e.target.value)} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary">{t('addWorkOrder')}</button>
        </form>

        </details>
        {workOrders.map((w) => (
          <div key={w.id} className="row between" style={{ padding: '10px 0', borderTop: '1px solid #E2E8F0' }}>
            <div>
              <strong>{w.subcontractors?.company_name}</strong> → #{w.jobs?.job_number} {w.jobs?.title}
              <div className="muted">{w.scope} {w.agreed_amount ? `· $${Number(w.agreed_amount).toFixed(2)}` : ''} {w.scheduled_date ? `· ${w.scheduled_date}` : ''}</div>
            </div>
            <select value={w.status} onChange={(e) => updateWoStatus(w.id, e.target.value as any)} style={{ minHeight: 38, borderRadius: 8, padding: '4px 8px' }}>
              <option value="accepted">Accepted</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="invoiced">Invoiced</option>
              <option value="paid">Paid</option>
            </select>
          </div>
        ))}
      </div>
    </div>
  );
};
