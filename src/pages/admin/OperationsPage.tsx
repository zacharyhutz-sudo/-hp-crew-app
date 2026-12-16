import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { Job } from '../../types/database';
import { uploadOpsFile, getSignedOpsUrl } from '../../lib/storage';

export const OperationsPage: React.FC = () => {
  const [phaseFilter,filter]=useState('');
  const [phaseStatus,show]=useState('');
  const [tab, setTab] = useState<'decisions' | 'phases' | 'permits' | 'punch'>('decisions');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [decisions, setDecisions] = useState<any[]>([]);
  const [phases, setPhases] = useState<any[]>([]);
  const [permits, setPermits] = useState<any[]>([]);
  const [punch, setPunch] = useState<any[]>([]);

  // Form states
  const [jobId, setJobId] = useState('');
  const [qText, setQText] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [blocksTomorrow, setBlocksTomorrow] = useState(false);

  const [phaseName, setPhaseName] = useState('');
  const [trade, setTrade] = useState('');
  const [predId, setPredId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [permitType, setPermitType] = useState('');
  const [permitNum, setPermitNum] = useState('');
  const [inspDate, setInspDate] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [blocksWork, setBlocksWork] = useState(false);

  const [punchTrade, setPunchTrade] = useState('');
  const [punchDesc, setPunchDesc] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [isWarranty, setIsWarranty] = useState(false);
  const [warrantyFile, setWarrantyFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    const [jRes, dRes, pRes, permRes, puRes] = await Promise.all([
      supabase.from('jobs').select('*').eq('status', 'active').order('job_number'),
      supabase.from('open_decisions').select('*, jobs(job_number, title)').order('blocks_tomorrow', { ascending: false }).order('due_date', { ascending: true }),
      supabase.from('job_phases').select('*, jobs(job_number, title, status)').order('start_date', { ascending: true }).order('created_at'),
      supabase.from('permits').select('*, jobs(job_number, title)').order('created_at', { ascending: false }),
      supabase.from('punch_items').select('*, jobs(job_number, title)').order('created_at', { ascending: false })
    ]);
    setJobs((jRes.data as Job[]) || []);
    setDecisions(dRes.data || []);
    setPhases(pRes.data || []);
    setPermits(permRes.data || []);
    setPunch(puRes.data || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const addDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobId || !qText.trim()) return;
    await supabase.from('open_decisions').insert({
      job_id: jobId, question: qText.trim(), owner_name: ownerName.trim() || 'Owner',
      due_date: dueDate || null, blocks_tomorrow: blocksTomorrow
    });
    setQText(''); setOwnerName(''); setDueDate(''); setBlocksTomorrow(false);
    await load();
  };

  const addPhase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobId || !phaseName.trim()) return;
    await supabase.from('job_phases').insert({
      job_id: jobId, phase_name: phaseName.trim(), trade: trade.trim() || null,
      predecessor_id: predId || null, start_date: startDate || null, end_date: endDate || null
    });
    setPhaseName(''); setTrade(''); setPredId(''); setStartDate(''); setEndDate('');
    await load();
  };

  const addPermit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobId || !permitType.trim()) return;
    await supabase.from('permits').insert({
      job_id: jobId, permit_type: permitType.trim(), permit_number: permitNum.trim() || null,
      inspection_date: inspDate || null, follow_up_owner: followUp.trim() || null, blocks_work: blocksWork
    });
    setPermitType(''); setPermitNum(''); setInspDate(''); setFollowUp(''); setBlocksWork(false);
    await load();
  };

  const addPunch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobId || !punchDesc.trim()) return;
    let wPath: string | null = null;
    if (warrantyFile) wPath = await uploadOpsFile('warranties', warrantyFile);
    await supabase.from('punch_items').insert({
      job_id: jobId, trade: punchTrade.trim() || 'General', description: punchDesc.trim(),
      return_visit_date: returnDate || null, is_warranty: isWarranty, warranty_path: wPath
    });
    setPunchTrade(''); setPunchDesc(''); setReturnDate(''); setIsWarranty(false); setWarrantyFile(null);
    await load();
  };

  const phaseMap = new Map(phases.map((p) => [p.id, p]));
  const jobPhases = phases.filter((p) => p.job_id === jobId);

  const openFile = async (path: string | null) => {
    const url = await getSignedOpsUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div>
      <div className="sub-tabs">
        <button type="button" className={`sub-tab-btn ${tab === 'decisions' ? 'active' : ''}`} onClick={() => setTab('decisions')}>Open Decisions</button>
        <button type="button" className={`sub-tab-btn ${tab === 'phases' ? 'active' : ''}`} onClick={() => setTab('phases')}>Phase Plan</button>
        <button type="button" className={`sub-tab-btn ${tab === 'permits' ? 'active' : ''}`} onClick={() => setTab('permits')}>Permits</button>
        <button type="button" className={`sub-tab-btn ${tab === 'punch' ? 'active' : ''}`} onClick={() => setTab('punch')}>Punch &amp; Warranty</button>
      </div>

      {tab === 'decisions' && (
        <>
          <details className="card fold"><summary>Log Open Decision / Follow-up</summary>
            <form onSubmit={addDecision}>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>Job</label>
                  <select value={jobId} onChange={(e) => setJobId(e.target.value)} required>
                    <option value="">--</option>
                    {jobs.map((j) => <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>Responsible Person</label>
                  <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Owner / Customer" required />
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>Due Date</label>
                  <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </div>
              </div>
              <div className="field">
                <label>Unanswered Question</label>
                <input value={qText} onChange={(e) => setQText(e.target.value)} placeholder="Confirm tile grout color before tomorrow 7:30 AM" required />
              </div>
              <div className="row between">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={blocksTomorrow} onChange={(e) => setBlocksTomorrow(e.target.checked)} style={{ width: 20, height: 20 }} />
                  Could stop tomorrow's work (pin to top)
                </label>
                <button type="submit" className="btn btn-primary">Add Decision</button>
              </div>
            </form></details>

          {decisions.map((d) => (
            <div className="card" key={d.id} style={d.blocks_tomorrow && d.status === 'open' ? { borderColor: '#B91C1C', borderWidth: 2 } : undefined}>
              <div className="row between">
                <div>
                  {d.blocks_tomorrow && d.status === 'open' && <span className="badge badge-red" style={{ marginRight: 8 }}>BLOCKS TOMORROW</span>}
                  <strong>#{d.jobs?.job_number} {d.jobs?.title}</strong>
                  <p style={{ margin: '6px 0 4px' }}>{d.question}</p>
                  <div className="muted">Owner: {d.owner_name} {d.due_date ? `· Due ${d.due_date}` : ''}</div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={async () => {
                  await supabase.from('open_decisions').update({ status: d.status === 'open' ? 'resolved' : 'open' }).eq('id', d.id);
                  await load();
                }}>
                  {d.status === 'open' ? 'Mark Resolved' : 'Reopen'}
                </button>
              </div>
            </div>
          ))}
        </>
      )}

      {tab === 'phases' && (
        <>
          <details className="card fold"><summary>Chronological Job Phase</summary>
            <form onSubmit={addPhase}>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>Job</label>
                  <select value={jobId} onChange={(e) => setJobId(e.target.value)} required>
                    <option value="">--</option>
                    {jobs.map((j) => <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>Phase Name</label>
                  <input value={phaseName} onChange={(e) => setPhaseName(e.target.value)} placeholder="Countertop Templating" required />
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>Depends On (Predecessor)</label>
                  <select value={predId} onChange={(e) => setPredId(e.target.value)}>
                    <option value="">None</option>
                    {jobPhases.map((p) => <option key={p.id} value={p.id}>{p.phase_name}</option>)}
                  </select>
                </div>
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}><label>Trade</label><input value={trade} onChange={(e) => setTrade(e.target.value)} /></div>
                <div className="field" style={{ flex: 1 }}><label>Start</label><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
                <div className="field" style={{ flex: 1 }}><label>End</label><input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></div>
              </div>
              <button type="submit" className="btn btn-primary">Add Phase</button>
            </form></details>

          <div className="finder">
            <select aria-label="Filter phases by job" value={phaseFilter} onChange={e=>filter(e.target.value)}>
              <option value="">Active jobs</option><option value="all">Including archived</option>
              {Array.from(new Map<string,string>(phases.map(p=>[p.job_id,'#'+p.jobs?.job_number+' '+p.jobs?.title]))).map(([id,label])=><option value={id} key={id}>{label}</option>)}
            </select>
            <select aria-label="Phase status" value={phaseStatus} onChange={e=>show(e.target.value)}>
              <option value="">All stages</option><option value="scheduled">Scheduled</option><option value="in_progress">In progress</option><option value="delayed">Delayed</option><option value="done">Done</option>
            </select>
          </div>
          {phases.filter(p=>(phaseFilter==='all'||(phaseFilter?p.job_id===phaseFilter:p.jobs?.status==='active'))&&(!phaseStatus||p.status===phaseStatus)).map((p) => {
            const pred = p.predecessor_id ? phaseMap.get(p.predecessor_id) : null;
            const predSlipped = pred && (pred.status === 'delayed' || (pred.end_date && p.start_date && pred.end_date > p.start_date));
            return (
              <div className="card" key={p.id}>
                <div className="row between">
                  <div>
                    <strong>#{p.jobs?.job_number}</strong> — <strong>{p.phase_name}</strong> {p.trade ? `(${p.trade})` : ''}
                    <div className="muted">{p.start_date||p.end_date?[p.start_date,p.end_date].filter(Boolean).join(' – '):'Dates not set'} {pred ? `· After: ${pred.phase_name}` : ''}</div>
                    {p.notes&&<p className="muted">{p.notes}</p>}
                    {predSlipped && <div className="alert alert-warn" style={{ marginTop: 8, marginBottom: 0 }}>Dependency slip: "{pred.phase_name}" is delayed or overlaps this start date.</div>}
                  </div>
                  <select value={p.status} onChange={async (e) => {
                    await supabase.from('job_phases').update({ status: e.target.value }).eq('id', p.id);
                    await load();
                  }} style={{ minHeight: 38, borderRadius: 8, padding: '4px 8px' }}>
                    <option value="scheduled">Scheduled</option>
                    <option value="in_progress">In Progress</option>
                    <option value="delayed">Delayed</option>
                    <option value="done">Done</option>
                  </select>
                </div>
              </div>
            );
          })}
        </>
      )}

      {tab === 'permits' && (
        <>
          <details className="card fold"><summary>Track Permit / Inspection</summary>
            <form onSubmit={addPermit}>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>Job</label>
                  <select value={jobId} onChange={(e) => setJobId(e.target.value)} required>
                    <option value="">--</option>
                    {jobs.map((j) => <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}><label>Permit Type</label><input value={permitType} onChange={(e) => setPermitType(e.target.value)} placeholder="Electrical Rough-In" required /></div>
                <div className="field" style={{ flex: 1 }}><label>Permit #</label><input value={permitNum} onChange={(e) => setPermitNum(e.target.value)} /></div>
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}><label>Inspection Date</label><input type="date" value={inspDate} onChange={(e) => setInspDate(e.target.value)} /></div>
                <div className="field" style={{ flex: 1 }}><label>Follow-up Owner</label><input value={followUp} onChange={(e) => setFollowUp(e.target.value)} /></div>
              </div>
              <div className="row between">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={blocksWork} onChange={(e) => setBlocksWork(e.target.checked)} style={{ width: 20, height: 20 }} />
                  Work waiting on approval
                </label>
                <button type="submit" className="btn btn-primary">Save Permit</button>
              </div>
            </form></details>

          {permits.map((pm) => (
            <div className="card" key={pm.id}>
              <div className="row between">
                <div>
                  <strong>#{pm.jobs?.job_number}</strong> — {pm.permit_type} {pm.permit_number ? `(#${pm.permit_number})` : ''}
                  {pm.blocks_work && pm.status !== 'passed' && <span className="badge badge-red" style={{ marginLeft: 8 }}>HOLD</span>}
                  <div className="muted">Inspection: {pm.inspection_date || 'TBD'} {pm.follow_up_owner ? `· Owner: ${pm.follow_up_owner}` : ''}</div>
                </div>
                <select value={pm.status} onChange={async (e) => {
                  await supabase.from('permits').update({ status: e.target.value }).eq('id', pm.id);
                  await load();
                }} style={{ minHeight: 38, borderRadius: 8, padding: '4px 8px' }}>
                  <option value="applied">Applied</option>
                  <option value="issued">Issued</option>
                  <option value="inspection_scheduled">Inspection Scheduled</option>
                  <option value="corrections_needed">Corrections Needed</option>
                  <option value="passed">Passed</option>
                </select>
              </div>
            </div>
          ))}
        </>
      )}

      {tab === 'punch' && (
        <>
          <details className="card fold"><summary>Punch Item / Warranty Callback</summary>
            <form onSubmit={addPunch}>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>Original Job</label>
                  <select value={jobId} onChange={(e) => setJobId(e.target.value)} required>
                    <option value="">--</option>
                    {jobs.map((j) => <option key={j.id} value={j.id}>#{j.job_number} {j.title}</option>)}
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}><label>Trade</label><input value={punchTrade} onChange={(e) => setPunchTrade(e.target.value)} placeholder="Paint / Trim" required /></div>
                <div className="field" style={{ flex: 1 }}><label>Return Visit</label><input type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} /></div>
              </div>
              <div className="field"><label>Description</label><input value={punchDesc} onChange={(e) => setPunchDesc(e.target.value)} required /></div>
              <div className="field"><label>Warranty File (optional)</label><input type="file" accept="application/pdf,image/*" onChange={(e) => setWarrantyFile(e.target.files?.[0] || null)} /></div>
              <div className="row between">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={isWarranty} onChange={(e) => setIsWarranty(e.target.checked)} style={{ width: 20, height: 20 }} />
                  Warranty callback
                </label>
                <button type="submit" className="btn btn-primary">Add Punch Item</button>
              </div>
            </form></details>

          {punch.map((pi) => (
            <div className="card" key={pi.id}>
              <div className="row between">
                <div>
                  <strong>#{pi.jobs?.job_number}</strong> [{pi.trade}] {pi.description}
                  {pi.is_warranty && <span className="badge badge-warn" style={{ marginLeft: 8 }}>Warranty</span>}
                  <div className="muted">Return visit: {pi.return_visit_date || 'Unscheduled'}</div>
                  {pi.warranty_path && (
                    <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 6 }} onClick={() => openFile(pi.warranty_path)}>View Warranty</button>
                  )}
                </div>
                <select value={pi.status} onChange={async (e) => {
                  await supabase.from('punch_items').update({ status: e.target.value }).eq('id', pi.id);
                  await load();
                }} style={{ minHeight: 38, borderRadius: 8, padding: '4px 8px' }}>
                  <option value="open">Open</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="verified_complete">Verified Complete</option>
                </select>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
};
