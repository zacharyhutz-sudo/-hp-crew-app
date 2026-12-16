import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { Job, Expense, DailyReport } from '../../types/database';
import { todayNY } from '../../lib/dates';
import { uploadOpsFile, getSignedOpsUrl } from '../../lib/storage';

function Attachment({file,onRemove,disabled}:{file:File;onRemove:()=>void;disabled:boolean}){
  const {lang}=useLang();
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const src=URL.createObjectURL(file);setUrl(src);
    return ()=>URL.revokeObjectURL(src);
  },[file]);
  return <div className="attachment">
    {url&&file.type.startsWith('image/')&&<img alt="" src={url}/>}
    <span>{file.name}</span><button type="button" disabled={disabled} className="btn btn-secondary" onClick={onRemove}>{lang==='es'?'Quitar':'Remove'}</button>
  </div>;
}
export const FieldHubPage: React.FC = () => {
  const { profile } = useAuth();
  const { t,lang } = useLang();
  const L=(en:string,es:string)=>lang==='es'?es:en;
  const [progress,setProgress]=useState('');
  const [opened,setOpened]=useState('');
  const uploaded=React.useRef(new WeakMap<File,string>());
  const upload=async(folder:string,file:File)=>{
    const stored=uploaded.current.get(file);
    if(stored)return stored;
    const path=await uploadOpsFile(folder,file);
    uploaded.current.set(file,path);return path;
  };
  const [subTab, setSubTab] = useState<'receipts' | 'report'>('receipts');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);

  // Receipt form state
  const [expJobId, setExpJobId] = useState('');
  const [vendor, setVendor] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('materials');
  const [isReimb, setIsReimb] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [expNotes, setExpNotes] = useState('');

  // Daily report form state
  const [repJobId, setRepJobId] = useState('');
  const [completedWork, setCompletedWork] = useState('');
  const [blockers, setBlockers] = useState('');
  const [nextNeeds, setNextNeeds] = useState('');
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!profile) return;
    const [jRes, eRes, rRes] = await Promise.all([
      supabase.from('jobs').select('*').eq('status', 'active').order('job_number'),
      supabase.from('expenses').select('*, jobs(id, job_number, title)').eq('submitted_by', profile.id).order('expense_date', { ascending: false }).limit(20),
      supabase.from('daily_reports').select('*, jobs(id, job_number, title)').eq('author_id', profile.id).order('report_date', { ascending: false }).limit(15)
    ]);
    if(jRes.error||eRes.error||rRes.error)setErr(t('offlineWarning'));
    if(jRes.data?.length===1){
      setExpJobId(prev=>prev||jRes.data![0].id);
      setRepJobId(prev=>prev||jRes.data![0].id);
    }
    setJobs((jRes.data as Job[]) || []);
    setExpenses((eRes.data as Expense[]) || []);
    setReports((rRes.data as DailyReport[]) || []);
  }, [profile,t]);

  useEffect(() => { load(); }, [load]);

  const submitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !profile || !expJobId) return;
    const cents = Math.round(parseFloat(amount) * 100);
    if (isNaN(cents) || cents <= 0) return;
    setBusy(true); setMsg(null); setErr(null);
    try {
      let receiptPath: string | null = null;
      if (receiptFile) {
        receiptPath = await upload(`receipts/${profile.id}`, receiptFile);
      }
      const { error } = await supabase.from('expenses').insert({
        job_id: expJobId,
        submitted_by: profile.id,
        expense_date: todayNY(),
        vendor: vendor.trim(),
        category,
        amount_cents: cents,
        is_reimbursement: isReimb,
        receipt_path: receiptPath,
        notes: expNotes.trim() || null
      });
      if (error) throw new Error(error.message);
      setVendor(''); setAmount(''); setExpNotes(''); setIsReimb(false); setReceiptFile(null);
      window.scrollTo(0,0);setMsg(t('receiptSubmitted'));
      await load();
    } catch (ex: any) {
      window.scrollTo(0,0);setErr(ex.message);
    } finally {
      setBusy(false);setProgress('');
    }
  };

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !profile || !repJobId || !completedWork.trim()) return;
    setBusy(true); setMsg(null); setErr(null);
    try {
      const paths: string[] = [];
      if (photoFiles) {
        for (const f of Array.from(photoFiles)) {
          setProgress(L('Uploading','Subiendo')+' '+(paths.length+1)+' / '+photoFiles.length);
          const p = await upload(`daily-reports/${profile.id}`, f);
          paths.push(p);
        }
      }
      const { error } = await supabase.from('daily_reports').insert({
        job_id: repJobId,
        author_id: profile.id,
        report_date: todayNY(),
        completed_work: completedWork.trim(),
        blockers: blockers.trim() || null,
        next_trade_needs: nextNeeds.trim() || null,
        photo_paths: paths
      });
      if (error) throw new Error(error.message);
      setCompletedWork(''); setBlockers(''); setNextNeeds(''); setPhotoFiles([]);
      window.scrollTo(0,0);setMsg(t('reportSubmitted'));
      await load();
    } catch (ex: any) {
      window.scrollTo(0,0);setErr(ex.message);
    } finally {
      setBusy(false);setProgress('');
    }
  };

  const openFile = async (path: string | null) => {
    setOpened('');
    const url = await getSignedOpsUrl(path);
    window.scrollTo(0,0);
    if(url)setOpened(url);else setErr(L('File unavailable.','Archivo no disponible.'));
  };

  return (
    <div>
      <div className="sub-tabs">
        <button type="button" disabled={busy} className={`sub-tab-btn ${subTab === 'receipts' ? 'active' : ''}`} onClick={() => { setOpened('');setSubTab('receipts'); setMsg(null); setErr(null); }}>
          {t('receiptsTab')}
        </button>
        <button type="button" disabled={busy} className={`sub-tab-btn ${subTab === 'report' ? 'active' : ''}`} onClick={() => { setOpened('');setSubTab('report'); setMsg(null); setErr(null); }}>
          {t('dailyReportTab')}
        </button>
      </div>

      {opened&&<div className="card"><a className="btn btn-primary" href={opened} target="_blank" rel="noreferrer">{t('viewFile')} ↗</a> <button className="btn btn-secondary" onClick={()=>setOpened('')}>{t('close')}</button></div>}
      {msg && <div role="status" className="alert alert-ok">{msg}</div>}
      {err && <div className="alert alert-error">{err}</div>}

      {subTab === 'receipts' ? (
        <>
          <div className="card">
            <h3>{t('submitReceipt')}</h3>
            <form onSubmit={submitExpense}>
              <div className="field">
                <label>{t('navJobs')}</label>
                <select value={expJobId} onChange={(e) => setExpJobId(e.target.value)} required>
                  <option value="">--</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>
                  ))}
                </select>
              </div>
              <div className="row">
                <div className="field" style={{ flex: 2, minWidth: 160 }}>
                  <label>{t('vendor')}</label>
                  <input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="Home Depot" required />
                </div>
                <div className="field" style={{ flex: 1, minWidth: 120 }}>
                  <label>{t('amountUsd')}</label>
                  <input type="number" inputMode="decimal" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="45.80" required />
                </div>
              </div>
              <div className="field">
                <label>{t('category')}</label>
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="materials">{L('Materials','Materiales')}</option>
                  <option value="fuel">{L('Fuel / Mileage','Combustible / Millas')}</option>
                  <option value="tools">{L('Tools / Rentals','Herramientas / Alquileres')}</option>
                  <option value="dump">{L('Dump / Disposal','Residuos')}</option>
                  <option value="other">{L('Other','Otro')}</option>
                </select>
              </div>
              <div className="field">
                <label>{t('receiptPhoto')}</label>
                <input type="file" accept="image/*,application/pdf" disabled={busy} onChange={(e) => {const file=e.target.files?.[0];if(file)setReceiptFile(file);e.target.value='';}} />
                {receiptFile&&<Attachment file={receiptFile} onRemove={()=>setReceiptFile(null)} disabled={busy}/>}
              </div>
              <div className="field">
                <label>{L('Notes (optional)','Notas (opcional)')}<input value={expNotes} onChange={e=>setExpNotes(e.target.value)}/></label>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                <input type="checkbox" checked={isReimb} onChange={(e) => setIsReimb(e.target.checked)} style={{ width: 20, height: 20 }} />
                {t('employeeReimbursement')}
              </label>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? t('loading') : t('submitReceipt')}
              </button>
            </form>
          </div>

          {expenses.map((ex) => (
            <div className="card" key={ex.id}>
              <div className="row between">
                <strong>{ex.vendor} — ${(ex.amount_cents / 100).toFixed(2)}</strong>
                <span className={`badge ${ex.status === 'approved' ? 'badge-green' : ex.status === 'rejected' ? 'badge-red' : 'badge-warn'}`}>
                  {ex.status==='approved'?t('statusApproved'):ex.status==='pending'?t('statusPending'):L('Rejected','Rechazado')}
                </span>
              </div>
              <div className="muted">
                {ex.expense_date} · #{ex.jobs?.job_number} {ex.jobs?.title} {ex.is_reimbursement ? L('· Reimbursement','· Reembolso') : ''}
              </div>
              {ex.receipt_path && (
                <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={() => openFile(ex.receipt_path)}>
                  {t('viewFile')}
                </button>
              )}
            </div>
          ))}
        </>
      ) : (
        <>
          <div className="card">
            <h3>{t('dailyReportTitle')}</h3>
            <form onSubmit={submitReport}>
              <div className="field">
                <label>{t('navJobs')}</label>
                <select value={repJobId} onChange={(e) => setRepJobId(e.target.value)} required>
                  <option value="">--</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>{t('completedWork')}</label>
                <textarea value={completedWork} onChange={(e) => setCompletedWork(e.target.value)} required />
              </div>
              <details className="fold"><summary>{L('Blockers and next steps (optional)','Obstáculos y próximos pasos (opcional)')}</summary>
              <div className="field">
                <label>{t('blockers')}</label>
                <textarea value={blockers} onChange={(e) => setBlockers(e.target.value)} />
              </div>
              <div className="field">
                <label>{t('nextTradeNeeds')}</label>
                <textarea value={nextNeeds} onChange={(e) => setNextNeeds(e.target.value)} />
              </div>
              </details>
              <div className="field">
                <label>{t('jobPhotos')}</label>
                <input type="file" accept="image/*" multiple disabled={busy} onChange={e=>{
                  const incoming=Array.from(e.target.files||[]);
                  setPhotoFiles(prev=>[...prev,...incoming].filter((f,i,all)=>all.findIndex(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified)===i));
                  e.target.value='';
                }}/>
                {photoFiles.map((file,i)=><Attachment file={file} key={i} disabled={busy} onRemove={()=>setPhotoFiles(prev=>prev.filter(f=>f!==file))}/>)}
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? progress||t('loading') : t('submitReport')}
              </button>
            </form>
          </div>

          {reports.map((r) => (
            <div className="card" key={r.id}>
              <div className="row between">
                <strong>#{r.jobs?.job_number} {r.jobs?.title}</strong>
                <span className="muted">{r.report_date}</span>
              </div>
              <p style={{ margin: '6px 0' }}>{r.completed_work}</p>
              {r.photo_paths?.map((path,i)=><button type="button" className="btn btn-secondary" key={path} onClick={()=>openFile(path)}>{L('Photo','Foto')} {i+1}</button>)}
              {r.blockers && <p className="muted"><strong>{t('blockers')}</strong> {r.blockers}</p>}
              {r.next_trade_needs && <p className="muted"><strong>{t('nextTradeNeeds')}</strong> {r.next_trade_needs}</p>}
            </div>
          ))}
        </>
      )}
    </div>
  );
};
