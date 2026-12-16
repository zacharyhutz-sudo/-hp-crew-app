import {Receipt} from './Requests';
import {requestNames} from './api';
import React,{useEffect,useState,useCallback,useMemo,useRef} from 'react';
import {client,Entry,labels} from './api';
import {FileLink} from './Home';

type Item=Entry&{job:string;project:string;number:string;name:string|null;reviewed:string|null;hidden:boolean};
type Feed={newInvoices:string[];items:Item[];failures:string[]};
export default function Inbox({token,es}:{token:string;es:boolean}){
 const call=useMemo(()=>client(token),[token]);
 const [data,set]=useState<Feed>();
 const [err,fail]=useState('');
 const [busy,wait]=useState('');
 const [mode,show]=useState<'new'|'history'|'closed'>('new');
 const [limit,more]=useState(3);
 const seq=useRef(0);
 const L=(en:string,spanish:string)=>es?spanish:en;
 const load=useCallback(async()=>{
   const n=++seq.current;
   try{const feed=await call<Feed>('inbox');if(seq.current===n){set(feed);fail('');}}
   catch{if(seq.current===n)fail(es?'No se pudo actualizar la bandeja.':'Couldn’t refresh customer activity.');}
 },[call,es]);
 useEffect(()=>{
   load();
   const check=()=>{if(!document.hidden)load();};
   const id=setInterval(check,30000);window.addEventListener('focus',check);
   return ()=>{seq.current++;clearInterval(id);window.removeEventListener('focus',check);};
 },[load]);
 const review=async(i:Item)=>{
   wait(i.id);
   try{await call('review',{job:i.job,item:i.id,done:i.reviewed?'no':'yes'});await load();}
   catch{fail(L('Couldn’t update this item. Try again.','No se pudo actualizar.'));}
   finally{wait('');}
 };
 const items=data?.items||[];
 const pending=items.filter(i=>!i.reviewed);
 const history=mode==='history';
 const visible=history?items.filter(i=>i.reviewed):pending;
 const toggle=(next:typeof mode)=>{show(next);more(3);};
 return <section className={'card hp-inbox'+(pending.length?' has-new':'')}>
   <div className="row between">
     <button className="hp-text" onClick={()=>toggle(mode==='closed'?'new':'closed')} aria-expanded={mode!=='closed'}>
       {L('Customer inbox','Bandeja de clientes')} <strong aria-live="polite">{data?pending.length:'…'}</strong> {mode==='closed'?'▸':'▾'}
     </button>
     <button className="hp-text" onClick={()=>toggle(history?'new':'history')}>{history?L('New','Nuevos'):L('Reviewed','Revisados')}</button>
   </div>
   {err&&<div role="alert">{err} <button className="hp-text" onClick={load}>{L('Retry','Reintentar')}</button></div>}
   {!!data?.newInvoices.length&&<p>{L('New invoices to review','Facturas nuevas')} · {data.newInvoices.join(', ')}<br/><small>{L('Jobs → Customer portal → Share → Automatic sharing','Trabajos → Portal → Compartir → Compartir automáticamente')}</small></p>}
   {!!data?.failures.length&&<p role="alert">{L('Check QuickBooks sync','Revisar QuickBooks')} · {data.failures.join(', ')}</p>}
   {mode!=='closed'&&data&&<>
     {!visible.length&&<small className="muted">{history?L('Nothing reviewed yet','Sin revisiones'):L('All caught up','Todo al día')}</small>}
     {visible.slice(0,limit).map(i=><article key={i.id}>
       <small>#{i.number} · {i.project} · {i.name||L('Homeowner','Cliente')}</small>
       <h3>{i.request?requestNames[i.request.type]:i.reply?L('Response','Respuesta'):labels[i.kind]} · {i.title}</h3>
       {i.request?<>{i.note&&<p>{i.note}</p>}<Receipt entry={i} admin/></>:(i.reply||i.note)&&<p>{i.reply||i.note}</p>}
       <small>{new Date(i.created).toLocaleString(es?'es-US':'en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/New_York'})} ET {i.hidden&&L('· Unshared','· Oculto')}</small>
       <div className="row">
         <FileLink entry={i} call={call} job={i.job}/>
         {i.kind==='task'&&i.state!=='done'&&!i.hidden&&<button className="btn btn-secondary" disabled={!!busy} onClick={async()=>{
           wait(i.id);try{await call('complete',{job:i.job,item:i.id});await load();}catch{fail(L('Couldn’t complete task','No se pudo completar'));}finally{wait('');}
         }}>{i.request?L('Close request','Cerrar solicitud'):L('Complete task','Completar tarea')}</button>}
         <button className="btn btn-primary" disabled={!!busy} onClick={()=>review(i)}>{history?L('Reopen','Reabrir'):L('Mark reviewed','Marcar revisado')}</button>
       </div>
     </article>)}
     {visible.length>limit&&<button className="hp-text" onClick={()=>more(limit+10)}>{L('Show more','Mostrar más')} ({visible.length-limit})</button>}
   </>}
 </section>;
}
