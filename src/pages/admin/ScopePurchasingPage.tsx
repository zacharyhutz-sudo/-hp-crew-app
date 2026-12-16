import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { Job, WorkOrder } from '../../types/database';
import { uploadOpsFile, getSignedOpsUrl } from '../../lib/storage';

export const ScopePurchasingPage: React.FC = () => {
  const { profile } = useAuth();
  const isApprover = profile?.role === 'approver';
  const [outstanding,filter]=useState(false);
  const [tab, setTab] = useState<'selections' | 'co' | 'po' | 'checks'>('selections');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [selections, setSelections] = useState<any[]>([]);
  const [changeOrders, setChangeOrders] = useState<any[]>([]);
  const [pos, setPos] = useState<any[]>([]);
  const [checks, setChecks] = useState<any[]>([]);

  const [jobId, setJobId] = useState('');
  const [selProduct, setSelProduct] = useState('');
  const [selModel, setSelModel] = useState('');
  const [selDeadline, setSelDeadline] = useState('');
  const [selFile, setSelFile] = useState<File | null>(null);

  const [coTitle, setCoTitle] = useState('');
  const [coScope, setCoScope] = useState('');
  const [coPrice, setCoPrice] = useState('');
  const [coFile, setCoFile] = useState<File | null>(null);

  const [poVendor, setPoVendor] = useState('');
  const [poItem, setPoItem] = useState('');
  const [poQty, setPoQty] = useState('1');
  const [poDate, setPoDate] = useState('');

  const [chkWoId, setChkWoId] = useState('');
  const [chkInvNum, setChkInvNum] = useState('');
  const [chkInvAmt, setChkInvAmt] = useState('');
  const [chkPrior, setChkPrior] = useState('0');
  const [chkFieldOk, setChkFieldOk] = useState(false);
  const [chkDisc, setChkDisc] = useState(false);
  const [chkNote, setChkNote] = useState('');

  const load = useCallback(async () => {
    const [jRes, wRes, sRes, cRes, pRes, chRes] = await Promise.all([
      supabase.from('jobs').select('*').eq('status', 'active').order('job_number'),
      supabase.from('work_orders').select('*, jobs(id, job_number, title), subcontractors(id, company_name, trade)'),
      supabase.from('customer_selections').select('*, jobs(job_number, title)').order('decision_deadline', { ascending: true }),
      supabase.from('change_orders').select('*, jobs(job_number, title)').order('created_at', { ascending: false }),
      supabase.from('purchase_orders').select('*, jobs(job_number, title)').order('expected_delivery', { ascending: true }),
      isApprover ? supabase.from('job_invoice_checks').select('*, work_orders(*, jobs(job_number, title), subcontractors(company_name))').order('created_at', { ascending: false }) : Promise.resolve({ data: [] })
    ]);
    setJobs((jRes.data as Job[]) || []);
    setWorkOrders((wRes.data as WorkOrder[]) || []);
    setSelections(sRes.data || []);
    setChangeOrders(cRes.data || []);
    setPos(pRes.data || []);
    setChecks((chRes as any).data || []);
  }, [isApprover]);

  useEffect(() => { load(); }, [load]);

  const openFile = async (path: string | null) => {
    const url = await getSignedOpsUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div>
      <div className="sub-tabs">
        <button type="button" className={`sub-tab-btn ${tab === 'selections' ? 'active' : ''}`} onClick={() => setTab('selections')}>Selections</button>
        <button type="button" className={`sub-tab-btn ${tab === 'co' ? 'active' : ''}`} onClick={() => setTab('co')}>Change Orders</button>
        <button type="button" className={`sub-tab-btn ${tab === 'po' ? 'active' : ''}`} onClick={() => setTab('po')}>Purchasing</button>
        {isApprover && (
          <button type="button" className={`sub-tab-btn ${tab === 'checks' ? 'active' : ''}`} onClick={() => setTab('checks')}>3-Way Checks</button>
        )}
      </div>

      {tab === 'selections' && (
        <>
          <details className="card fold"><summary>Customer Selection &amp; Approval</summary>
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!jobId || !selProduct.trim()) return;
              let path: string | null = null;
              if (selFile) path = await uploadOpsFile('selections', selFile);
              await supabase.from('customer_selections').insert({
                job_id: jobId, product_name: selProduct.trim(), model_finish: selModel.trim() || null,
                decision_deadline: selDeadline || null, approval_doc_path: path
              });
              setSelProduct(''); setSelModel(''); setSelDeadline(''); setSelFile(null);
              await load();
            }}>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>Job</label>
                  <select value={jobId} onChange={(e) => setJobId(e.target.value)} required>
                    <option value="">--</option>
                    {jobs.map((j) => <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}><label>Product</label><input value={selProduct} onChange={(e) => setSelProduct(e.target.value)} placeholder="Vanity Faucet" required /></div>
                <div className="field" style={{ flex: 1 }}><label>Model / Finish</label><input value={selModel} onChange={(e) => setSelModel(e.target.value)} placeholder="Brushed Nickel" /></div>
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}><label>Decision Deadline</label><input type="date" value={selDeadline} onChange={(e) => setSelDeadline(e.target.value)} /></div>
                <div className="field" style={{ flex: 2 }}><label>Signed Drawing / Approval (PDF/photo)</label><input type="file" accept="application/pdf,image/*" onChange={(e) => setSelFile(e.target.files?.[0] || null)} /></div>
              </div>
              <button type="submit" className="btn btn-primary">Save Selection</button>
            </form></details>
          {selections.map((s) => (
            <div className="card" key={s.id}>
              <div className="row between">
                <div>
                  <strong>#{s.jobs?.job_number}</strong> — {s.product_name} {s.model_finish ? `(${s.model_finish})` : ''}
                  <div className="muted">Deadline: {s.decision_deadline || 'None'}</div>
                  {s.approval_doc_path && <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 6 }} onClick={() => openFile(s.approval_doc_path)}>View Approval</button>}
                </div>
                <select value={s.status} onChange={async (e) => {
                  await supabase.from('customer_selections').update({ status: e.target.value }).eq('id', s.id);
                  await load();
                }} style={{ minHeight: 38, borderRadius: 8, padding: '4px 8px' }}>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="ordered">Ordered</option>
                </select>
              </div>
            </div>
          ))}
        </>
      )}

      {tab === 'co' && (
        <>
          <details className="card fold"><summary>Change Order / Extra Work</summary>
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!jobId || !coTitle.trim()) return;
              let path: string | null = null;
              if (coFile) path = await uploadOpsFile('change-orders', coFile);
              await supabase.from('change_orders').insert({
                job_id: jobId, title: coTitle.trim(), requested_scope: coScope.trim(),
                owner_price: isApprover && coPrice ? parseFloat(coPrice) : null,
                approval_doc_path: path
              });
              setCoTitle(''); setCoScope(''); setCoPrice(''); setCoFile(null);
              await load();
            }}>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>Job</label>
                  <select value={jobId} onChange={(e) => setJobId(e.target.value)} required>
                    <option value="">--</option>
                    {jobs.map((j) => <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}
                  </select>
                </div>
                <div className="field" style={{ flex: 2 }}><label>Title</label><input value={coTitle} onChange={(e) => setCoTitle(e.target.value)} placeholder="Add recessed shower niche" required /></div>
                {isApprover && <div className="field" style={{ flex: 1 }}><label>Owner Price ($)</label><input type="number" step="0.01" value={coPrice} onChange={(e) => setCoPrice(e.target.value)} /></div>}
              </div>
              <div className="field"><label>Requested Scope</label><textarea value={coScope} onChange={(e) => setCoScope(e.target.value)} required /></div>
              <div className="field"><label>Written Customer Approval (PDF/photo)</label><input type="file" accept="application/pdf,image/*" onChange={(e) => setCoFile(e.target.files?.[0] || null)} /></div>
              <button type="submit" className="btn btn-primary">Log Change Order</button>
            </form></details>
          {changeOrders.map((c) => (
            <div className="card" key={c.id}>
              <div className="row between">
                <div>
                  <strong>#{c.jobs?.job_number}</strong> — {c.title} {isApprover && c.owner_price ? `($${Number(c.owner_price).toFixed(2)})` : ''}
                  <p style={{ margin: '6px 0' }}>{c.requested_scope}</p>
                  {c.approval_doc_path && <button type="button" className="btn btn-secondary btn-sm" onClick={() => openFile(c.approval_doc_path)}>View Approval</button>}
                </div>
                <select value={c.status} onChange={async (e) => {
                  await supabase.from('change_orders').update({ status: e.target.value }).eq('id', c.id);
                  await load();
                }} style={{ minHeight: 38, borderRadius: 8, padding: '4px 8px' }}>
                  <option value="requested">Requested</option>
                  <option value="priced">Priced</option>
                  <option value="approved">Approved</option>
                  <option value="released_to_crew">Released to Crew</option>
                  <option value="billed">Billed</option>
                </select>
              </div>
            </div>
          ))}
        </>
      )}

      {tab === 'po' && (
        <>
          <details className="card fold"><summary>Purchasing, Deliveries &amp; Returns</summary>
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!jobId || !poVendor.trim() || !poItem.trim()) return;
              await supabase.from('purchase_orders').insert({
                job_id: jobId, vendor: poVendor.trim(), item_description: poItem.trim(),
                qty_ordered: parseFloat(poQty) || 1, expected_delivery: poDate || null
              });
              setPoVendor(''); setPoItem(''); setPoQty('1'); setPoDate('');
              await load();
            }}>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>Job</label>
                  <select value={jobId} onChange={(e) => setJobId(e.target.value)} required>
                    <option value="">--</option>
                    {jobs.map((j) => <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}><label>Vendor</label><input value={poVendor} onChange={(e) => setPoVendor(e.target.value)} required /></div>
                <div className="field" style={{ flex: 1 }}><label>Expected Delivery</label><input type="date" value={poDate} onChange={(e) => setPoDate(e.target.value)} /></div>
              </div>
              <div className="row">
                <div className="field" style={{ flex: 3 }}><label>Item</label><input value={poItem} onChange={(e) => setPoItem(e.target.value)} required /></div>
                <div className="field" style={{ flex: 1 }}><label>Qty</label><input type="number" step="0.5" value={poQty} onChange={(e) => setPoQty(e.target.value)} /></div>
              </div>
              <button type="submit" className="btn btn-primary">Add Order</button>
            </form></details>
          <button className="btn btn-secondary" style={{marginBottom:12}} aria-pressed={outstanding} onClick={()=>filter(!outstanding)}>
            {outstanding?'Show all orders':'Outstanding orders'} · {pos.filter(po=>!['delivered','credited'].includes(po.status)).length}
          </button>
          {pos.filter(po=>!outstanding||!['delivered','credited'].includes(po.status)).map((po) => (
            <div className="card" key={po.id}>
              <div className="row between">
                <div>
                  <strong>#{po.jobs?.job_number}</strong> — {po.item_description} ({po.vendor})
                  <div className="muted">Qty: {po.qty_ordered} · ETA: {po.expected_delivery || 'TBD'}</div>
                </div>
                <select value={po.status} onChange={async (e) => {
                  await supabase.from('purchase_orders').update({ status: e.target.value }).eq('id', po.id);
                  await load();
                }} style={{ minHeight: 38, borderRadius: 8, padding: '4px 8px' }}>
                  <option value="ordered">Ordered</option>
                  <option value="partial">Partial</option>
                  <option value="delivered">Delivered</option>
                  <option value="return_needed">Return / Damaged</option>
                  <option value="credited">Credited</option>
                </select>
              </div>
            </div>
          ))}
        </>
      )}

      {tab === 'checks' && isApprover && (
        <>
          <details className="card fold"><summary>3-Way Job Check (Work Order + Field Sign-off + Invoice)</summary>
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!chkWoId) return;
              await supabase.from('job_invoice_checks').insert({
                work_order_id: chkWoId, invoice_number: chkInvNum.trim() || null,
                invoice_amount: chkInvAmt ? parseFloat(chkInvAmt) : null,
                prior_paid: chkPrior ? parseFloat(chkPrior) : 0,
                field_confirmed: chkFieldOk, has_discrepancy: chkDisc, discrepancy_note: chkNote.trim() || null
              });
              setChkInvNum(''); setChkInvAmt(''); setChkPrior('0'); setChkFieldOk(false); setChkDisc(false); setChkNote('');
              await load();
            }}>
              <div className="field">
                <label>Approved Work Order</label>
                <select value={chkWoId} onChange={(e) => setChkWoId(e.target.value)} required>
                  <option value="">--</option>
                  {workOrders.map((w) => <option key={w.id} value={w.id}>#{w.jobs?.job_number} {w.subcontractors?.company_name} — {w.scope} (${w.agreed_amount ?? '?'})</option>)}
                </select>
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}><label>Invoice #</label><input value={chkInvNum} onChange={(e) => setChkInvNum(e.target.value)} /></div>
                <div className="field" style={{ flex: 1 }}><label>Invoice Amount ($)</label><input type="number" step="0.01" value={chkInvAmt} onChange={(e) => setChkInvAmt(e.target.value)} /></div>
                <div className="field" style={{ flex: 1 }}><label>Prior Paid ($)</label><input type="number" step="0.01" value={chkPrior} onChange={(e) => setChkPrior(e.target.value)} /></div>
              </div>
              <div className="row" style={{ marginBottom: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}><input type="checkbox" checked={chkFieldOk} onChange={(e) => setChkFieldOk(e.target.checked)} style={{ width: 20, height: 20 }} />Field work confirmed complete</label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}><input type="checkbox" checked={chkDisc} onChange={(e) => setChkDisc(e.target.checked)} style={{ width: 20, height: 20 }} />Flag discrepancy for owner</label>
              </div>
              {chkDisc && <div className="field"><label>Discrepancy Note</label><input value={chkNote} onChange={(e) => setChkNote(e.target.value)} /></div>}
              <button type="submit" className="btn btn-primary">Record Check</button>
            </form></details>
          {checks.map((c) => (
            <div className="card" key={c.id} style={c.has_discrepancy ? { borderColor: '#B91C1C' } : undefined}>
              <div className="row between">
                <div>
                  <strong>{c.work_orders?.subcontractors?.company_name}</strong> — #{c.work_orders?.jobs?.job_number}
                  <div className="muted">WO: ${c.work_orders?.agreed_amount ?? '?'} · Inv #{c.invoice_number || '—'}: ${c.invoice_amount ?? '?'} · Prior paid: ${c.prior_paid}</div>
                  {c.discrepancy_note && <p style={{ color: '#B91C1C', margin: '6px 0 0' }}>{c.discrepancy_note}</p>}
                </div>
                <span className={`badge ${c.has_discrepancy ? 'badge-red' : c.field_confirmed ? 'badge-green' : 'badge-warn'}`}>
                  {c.has_discrepancy ? 'Discrepancy' : c.field_confirmed ? 'Matched' : 'Needs Field Confirm'}
                </span>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
};
