import React,{useState} from 'react';
import {Call,dateLabel,View} from './api';

type Offer={key:string;version:string;title:string;name:string;note:string;day:string;linked:boolean};
type Tools={data:View;call:Call;linked:boolean;run:(fn:()=>Promise<unknown>,message:string)=>void};

export function ProjectTools({data:d,call,linked,run}:Tools){
 const [phase,link]=useState<Record<string,string>>({});
 const [offers,set]=useState<Offer[]>();
 const [err,fail]=useState('');
 const [busy,wait]=useState(false);
 const job=d.job;
 const load=async()=>{
   if(busy)return;
   wait(true);fail('');
   try{set((await call<{list:Offer[]}>('estimateList',{job})).list);}
   catch(e){fail(e instanceof Error?e.message:'Check QuickBooks.');set(undefined);}
   finally{wait(false);}
 };
 const setting=(field:string,on:boolean)=>run(()=>call('projectSetting',{job,field,enabled:on?'no':'yes'}),on?'Sharing stopped.':'Shared. Changes will appear automatically.');
 return <>
   <details className="card fold"><summary>Timeline &amp; subcontractors</summary>
     <h3>Project timeline</h3>
     <p className="muted">Phase names, dates, progress and target finish will stay in sync with Operations. Review the names before sharing.</p>
     {d.target&&<p>Target · {dateLabel(d.target)}</p>}
     <ul>{d.phases?.map((p,i)=><li key={i}>{p.title} · {p.state.replace(/_/g,' ')}</li>)}</ul>
     <button className="btn btn-secondary" onClick={()=>setting('phases',!!d.phasesOn)}>{d.phasesOn?'Hide timeline':'Share timeline'}</button>
     <h3>Assigned subcontractors</h3>
     <p className="muted">Only active companies and trades from work orders. Future assignments are included.</p>
     <ul>{d.trades?.map((t,i)=><li key={i}>{t.company} · {t.trade}</li>)}</ul>
     <button className="btn btn-secondary" onClick={()=>setting('team',!!d.teamOn)}>{d.teamOn?'Hide companies':'Share companies'}</button>
   </details>
   {linked&&<details className="card fold" onToggle={e=>{if(e.currentTarget.open&&!offers)load();}}>
     <summary>QuickBooks estimates</summary>
     <p className="muted">Check the project before sharing. Customers get the estimate number, date, amount and status as shown here.</p>
     {busy&&<p>Loading estimates…</p>}
     {err&&<p role="alert">{err}</p>}
     {offers?.length===0&&<p>No matching estimates.</p>}
     {offers?.map(o=><article key={o.key} className="hp-source">
       <small>{o.name} · {dateLabel(o.day)} {o.linked?'· Linked to job':''}</small>
       <strong>{o.title} · {o.note}</strong>
       {d.estimates?.includes('estimate:'+o.key)?<small>Shared · Unshare the old copy before replacing it.</small>:
       <button className="btn btn-secondary" disabled={busy} onClick={()=>{
         if(confirm('Share '+o.title+' · '+o.note+' on '+d.title+'?'))run(()=>call('shareEstimate',{job,key:o.key,version:o.version}),'Estimate shared.');
       }}>Share summary</button>}
     </article>)}
     <button className="hp-text" disabled={busy} onClick={load}>Refresh estimates</button>
   </details>}
   <details className="card fold"><summary>Job photos &amp; documents · {d.catalogue?.length||0}</summary>
     <p className="muted">Review daily report photos, selection approvals, change orders and warranties for private details before sharing.</p>
     {!d.catalogue?.length&&<p>No unshared files for this job.</p>}
     {d.catalogue?.map(f=><article className="hp-source" key={f.key}>
       <strong>{f.title} {f.day&&'· '+dateLabel(f.day)}</strong>
       {f.kind==='photo'&&d.phasesOn&&!!d.phases?.length&&<label>Milestone (optional)
         <select value={phase[f.key]||''} onChange={e=>link({...phase,[f.key]:e.target.value})}>
           <option value="">Files only</option>{d.phases.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
         </select></label>}
       <div className="row">
         <button className="btn btn-secondary" onClick={async()=>{
           const tab=window.open('about:blank','_blank');
           try{
             if(tab)tab.opener=null;
             const {url}=await call<{url:string}>('previewSource',{job,key:f.key});
             if(tab)tab.location.replace(url);else window.location.assign(url);
           }catch{tab?.close();alert('File unavailable. Refresh the project.');}
         }}>Preview</button>
         <button className="btn btn-primary" onClick={()=>run(()=>call('shareSource',{job,key:f.key,...(d.phasesOn&&phase[f.key]?{phase:phase[f.key]}:{})}),'Shared with this project.')}>Share file</button>
       </div>
     </article>)}
   </details>
   <details className="card fold"><summary>Email alerts · {d.alerts?'On':'Off'}</summary>
     <p className="muted">Email me about new homeowner uploads, requests and replies on this job.</p>
     {!d.emailReady&&<p>Delivery is not configured. The dashboard inbox stays active.</p>}
     {!d.hasEmail&&<p>A confirmed account email is required.</p>}
     <button className="btn btn-secondary" disabled={!d.alerts&&(!d.emailReady||!d.hasEmail)} onClick={()=>run(()=>call('alerts',{job,enabled:d.alerts?'no':'yes'}),'Email settings saved.')}>{d.alerts?'Turn off alerts':'Email me'}</button>
   </details>
 </>;
}
