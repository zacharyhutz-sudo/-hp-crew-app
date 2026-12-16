import React,{useState} from 'react';
import {Call,View,dollars,dateLabel} from './api';

type Choices={customer:string;realm:string;name:string;ids:string[];invoices:{id:string;number:string;day:string;total:number;due:number}[]};
export default function Sharing({data,linked,call,run}:{data:View;linked:boolean;call:Call;run:(action:()=>Promise<unknown>,notice:string)=>void}){
 const {job,automatic,billing,schedule}=data;
 const [choices,choose]=useState<Choices>();
 const [selected,set]=useState<string[]>([]);
 const [err,fail]=useState('');
 const [busy,wait]=useState(false);
 const load=async()=>{
   wait(true);fail('');
   try{const list=await call<Choices>('billingList',{job});choose(list);set(list.ids.filter(id=>list.invoices.some(i=>i.id===id)));}
   catch(e){fail(e instanceof Error?e.message:'Unable to load invoices.');}finally{wait(false);}
 };
 return <details className="card fold"><summary>Automatic sharing · {automatic||schedule?'On':'Off'}</summary>
   <h3>Work dates</h3>
   <p className="muted">Show upcoming crew assignment dates only. Names, times and notes stay private.</p>
   <button className="btn btn-secondary" onClick={()=>run(()=>call('schedule',{job,enabled:schedule?'no':'yes'}),schedule?'Automatic dates hidden.':'Work dates shared.')}>{schedule?'Stop sharing dates':'Share work dates'}</button>
   <h3>QuickBooks</h3>
   {data.failed&&<p role="alert">Refresh failed. Check the customer mapping and invoice selection.</p>}
   {automatic&&<div className="row">
     {billing&&<small>{billing.rows.length} invoices · {dollars(billing.due)} open · {new Date(billing.modified).toLocaleString()}</small>}
     <button className="btn btn-secondary" onClick={()=>run(()=>call('billingRefresh',{job}),'QuickBooks updated.')}>Refresh now</button>
     <button className="btn btn-secondary" onClick={()=>{if(confirm('Hide synced invoices and balances from this project?'))run(async()=>{await call('billingStop',{job});choose(undefined)},'Sync stopped.')}}>Stop sharing</button>
   </div>}
   {linked?<><p className="muted">Only selected invoices and their payment activity will sync. Select new invoices here as they’re issued.</p>
     <button className="btn btn-secondary" onClick={load} disabled={busy}>{busy?'Loading…':automatic?'Change invoices':'Choose invoices'}</button>
     {err&&<p role="alert">{err}</p>}
     {choices&&<>
       <h3>{choices.name||'QuickBooks customer'} · #{choices.customer}</h3>
       {!choices.invoices.length&&<p>No invoices found.</p>}
       {choices.invoices.map(i=><label key={i.id} className="hp-check">
         <input type="checkbox" checked={selected.includes(i.id)} onChange={e=>set(e.target.checked?[...selected,i.id]:selected.filter(id=>id!==i.id))}/>
         <span>#{i.number} · {dateLabel(i.day)}<br/>{dollars(i.total)} · {dollars(i.due)} open</span>
       </label>)}
       <p className="muted">Include all invoices for this job. The remaining contract uses the job contract less payments and credits on these invoices. This replaces manual balances. Unshare any manual invoices first.</p>
       <button className="btn btn-primary" disabled={!selected.length||busy} onClick={()=>{
         if(confirm('Share these '+selected.length+' invoices, payment activity and calculated balances with everyone on this job?'))run(async()=>{
           await call('billingSave',{job,ids:selected.join(','),realm:choices.realm,customer:choices.customer});choose(undefined);
         },'QuickBooks sharing enabled.');
       }}>Share selected ({selected.length})</button>
     </>}
   </>:<p className="muted">This job has no QuickBooks customer link. Use manual balances or link through the matching QuickBooks estimate.</p>}
 </details>;
}
