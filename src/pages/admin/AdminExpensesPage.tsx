import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useLang } from '../../i18n/LanguageContext';
import { Expense } from '../../types/database';
import { getSignedOpsUrl } from '../../lib/storage';

export const AdminExpensesPage: React.FC = () => {
  const { profile } = useAuth();
  const { t } = useLang();
  const [filter,setFilter]=useState('pending');
  const [error,showError]=useState('');
  const [busy,setBusy]=useState(false);
  const [preview,setPreview]=useState<{url:string;id:string}|null>(null);
  const [items, setItems] = useState<Expense[]>([]);

  const load = useCallback(async () => {
    const { data,error } = await supabase
      .from('expenses')
      .select('*, jobs(id, job_number, title), profiles!submitted_by(id, full_name)')
      .order('expense_date', { ascending: false })
      .limit(1000);
    if(error)showError(error.message);
    setItems((data as Expense[]) || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const setStatus = async (id: string, status: 'approved' | 'rejected') => {
    if(busy)return;
    if(status==='rejected'&&!window.confirm('Reject this expense?'))return;
    setBusy(true);showError('');
    const {error}=await supabase
      .from('expenses')
      .update({ status, approved_by: profile?.id || null, approved_at: new Date().toISOString() })
      .eq('id', id).eq('status',items.find(x=>x.id===id)?.status).select('id').single();
    setBusy(false);
    if(error){showError(error.message);return;}
    await load();
  };

  const openReceipt = async (path: string | null,id:string) => {
    if(preview?.id===id){setPreview(null);return;}
    const url = await getSignedOpsUrl(path);
    if(url)setPreview({url,id});else showError('Receipt unavailable.');
  };

  return (
    <div className="card">
      <h2>{t('navExpenses')}</h2>
      <div className="sub-tabs">{['pending','approved','rejected','all'].map(x=><button key={x} className={'sub-tab-btn '+(x===filter?'active':'')} onClick={()=>setFilter(x)}>{x[0].toUpperCase()+x.slice(1)} · {items.filter(e=>x==='all'||e.status===x).length}</button>)}</div>
      {error&&<p role="alert">{error}</p>}
      {items.filter(ex=>filter==='all'||ex.status===filter).map((ex) => (
        <div key={ex.id} style={{ padding: '12px 0', borderTop: '1px solid #E2E8F0' }}>
          <div className="row between">
            <div>
              <strong>{ex.vendor} — ${(ex.amount_cents / 100).toFixed(2)}</strong>{' '}
              {ex.is_reimbursement && <span className="badge badge-warn">Reimbursement</span>}
              <div className="muted">
                {ex.expense_date} · {ex.profiles?.full_name} · #{ex.jobs?.job_number} {ex.jobs?.title} ({ex.category})
              </div>
            </div>
            <span className={`badge ${ex.status === 'approved' ? 'badge-green' : ex.status === 'rejected' ? 'badge-red' : 'badge-warn'}`}>
              {ex.status}
            </span>
          </div>
          {ex.notes&&<p>{ex.notes}</p>}
          {preview?.id===ex.id&&<a href={preview.url} rel="noreferrer" target="_blank">
            {!ex.receipt_path?.toLowerCase().endsWith('.pdf')&&<img alt="Receipt" style={{display:'block',maxWidth:'100%',maxHeight:340}} src={preview.url}/>}Open original ↗</a>}
          <div className="row" style={{ marginTop: 8 }}>
            {ex.receipt_path && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openReceipt(ex.receipt_path,ex.id)}>
                {t('viewFile')}
              </button>
            )}
            {ex.status !== 'approved' && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => setStatus(ex.id, 'approved')}>
                {t('approve')}
              </button>
            )}
            {ex.status !== 'rejected' && (
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setStatus(ex.id, 'rejected')}>
                {t('reject')}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
