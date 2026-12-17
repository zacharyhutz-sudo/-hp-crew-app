import {ProjectTools} from './ProjectTools';
import {Template} from './api';
import {RequestFields,Receipt} from './Requests';
import {RequestType,requestNames} from './api';
import Sharing from './Sharing';
import React,{useCallback,useEffect,useState} from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Job } from '../types/database';
import {accept,Args,client,dateLabel,Kind,labels,Person,share,View} from './api';
import {FileLink,ProjectHome} from './Home';

const types={...labels,...requestNames};
const clean=(phone:string)=>phone.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
const errorText=(err:unknown)=>err instanceof Error?err.message:'Could not finish this action.';
const getValues=(form:HTMLFormElement)=>Object.fromEntries(new FormData(form)) as Args;
type Tab='Customers'|'Share'|'Preview';

export default function ManageHome({job,back}:{job:Job;back:()=>void}){
  const {session}=useAuth();
  const token=session?.access_token;
  const call=React.useMemo(()=>client(token),[token]);
  const [data,setData]=useState<View>();
  const [editing,edit]=useState<Person|'new'|null>(null);
  const [tab,select]=useState<Tab>('Customers');
  const [template,setTemplate]=useState<Template>();
  const [kind,choose]=useState<Kind|RequestType>('visit');
  const [busy,wait]=useState(false);
  const [err,fail]=useState('');
  const [msg,say]=useState('');
  const [link,setLink]=useState<{url:string;customer:Person}>();
  const [attach,setAttach]=useState('');
  const reload=useCallback(async()=>{
    if(!token)throw Error('Please sign in again.');
    const result=await call<View>('view',{job:job.id});
    if(!result.people)throw Error('Approver access required.');
    setData(result);
  },[job.id,call,token]);
  useEffect(()=>{reload().catch(e=>fail(errorText(e)));},[reload]);
  const show=(next:Tab)=>{
    if(busy)return;
    select(next);say('');fail('');setLink(undefined);edit(null);window.scrollTo(0,0);
    reload().catch(e=>fail(errorText(e)));
  };
  const run=async(fn:()=>Promise<unknown>,notice:string)=>{
    if(!token||busy)return;
    wait(true);fail('');say('');setLink(undefined);
    try{
      await fn();say(notice);edit(null);setAttach('');
      await reload();
    }catch(e){fail(errorText(e));}
    finally{wait(false);window.scrollTo(0,0);}
  };
  const change=(op:string,person:Person,question:string,notice:string)=>{
    if(window.confirm(question))run(()=>call(op,{job:job.id,person:person.id}),notice);
  };
  const people=data?.people||[];
  const onJob=(p:Person)=>p.jobs.some(j=>j.id===job.id);
  const here=people.filter(onJob);
  const other=people.filter(p=>!onJob(p));
  const existing=other.find(p=>p.id===attach);
  const generate=(customer:Person)=>{
    if(customer.jobs.length>1&&!window.confirm('This link opens all projects for '+customer.name+' including '+customer.jobs.map(j=>j.title).join(', ')+'. Continue?'))return;
    run(async()=>{
      const result=await call<{invite:string}>('invite',{job:job.id,person:customer.id});
      setLink({url:location.origin+'/home#invite='+result.invite,customer});
    },'Link ready. Any previous unused link is now invalid.');
  };
  const text=link?encodeURIComponent('Your HP Home Improvements project is ready. Open this private link within 7 days. '+link.url):'';
  const s=data?.summary;
  return <div className="hp-manage">
    <button className="hp-text" disabled={busy} onClick={back}>‹ Jobs</button>
    <div className="page-heading"><div><small>Customer portal · #{job.job_number}</small><h2>{job.title}</h2></div></div>
    <div className="sub-tabs">{(['Customers','Share','Preview'] as Tab[]).map(k=>
      <button key={k} disabled={busy} className={'sub-tab-btn '+(tab===k?'active':'')} onClick={()=>show(k)}>{k}</button>)}</div>
    {err&&<div className="alert alert-error" role="alert">{err} <button className="btn btn-secondary" onClick={()=>show(tab)}>Refresh</button></div>}
    {msg&&<p className="alert alert-ok" role="status">{msg}</p>}
    {!data&&!err&&<p role="status">Loading project…</p>}
    {data&&<fieldset disabled={busy}>
      {tab==='Preview'&&<>
        <p className="muted">Customer preview · Replies and uploads disabled</p>
        <div className="hp-preview"><ProjectHome data={data} call={call}/></div>
      </>}
      {tab==='Customers'&&<>
        {link&&<div className="card hp-link">
          <h3>Invite {link.customer.name}</h3>
          <p>One use · Expires in 7 days · Send privately</p>
          <div className="row">
            <button className="btn btn-primary" onClick={async()=>{
              try{await navigator.clipboard.writeText(link.url);say('Link copied.');}
              catch{fail('Select and copy the link below.');}
            }}>Copy link</button>
            {link.customer.phone&&<a className="btn btn-secondary" href={'sms:'+clean(link.customer.phone)+'?&body='+text}>Text</a>}
            {link.customer.email&&<a className="btn btn-secondary" href={'mailto:'+encodeURIComponent(link.customer.email)+'?subject=Your%20HP%20project&body='+text}>Email</a>}
            {!!navigator.share&&<button className="btn btn-secondary" onClick={()=>navigator.share({title:'Your project',url:link.url}).catch(()=>{})}>Share…</button>}
          </div>
          <input aria-label="Private sign-in link" readOnly value={link.url} onFocus={e=>e.target.select()}/>
        </div>}
        <div className="card"><div className="row between">
          <strong>Customers · {here.length}</strong>
          <button className="btn btn-primary" onClick={()=>{edit('new');setLink(undefined);say('');fail('');}}>+ Add customer</button>
        </div>
        {!here.length&&!editing&&<p className="muted">No one has access yet. Add a homeowner, then create their sign-in link.</p>}
        {editing&&<form key={editing==='new'?'new':editing.id} onSubmit={e=>{
          e.preventDefault();
          const values=getValues(e.currentTarget);
          if(values.phone&&clean(values.phone).length!==10){fail('Enter a US phone number.');return;}
          values.phone=clean(values.phone);
          if(editing!=='new'&&!window.confirm('Update this customer across their projects? They will need a new sign-in link.'))return;
          run(()=>call(editing==='new'?'add':'edit',{...values,job:job.id,...(editing==='new'?{}:{person:editing.id})}),'Customer saved. Create a link when you’re ready.');
        }}>
          <label>Name<input name="name" required maxLength={100} defaultValue={editing==='new'?(!here.length?job.customer_name||'':''):editing.name}/></label>
          <label>Phone (optional)<input type="tel" name="phone" defaultValue={editing==='new'?(!here.length?job.customer_phone||'':''):editing.phone||''}/></label>
          <label>Email (optional)<input name="email" type="email" defaultValue={editing==='new'?'':editing.email||''}/></label>
          <button className="btn btn-primary">Save customer</button> <button className="btn btn-secondary" type="button" onClick={()=>edit(null)}>Cancel</button>
        </form>}
        {here.map(p=><article className="metric-line" key={p.id}>
          <div className="row between"><strong>{p.name}</strong>
            <span className="badge badge-gray">{p.expires&&Date.parse(p.expires)>Date.now()?'Link ready':p.last_seen?'Opened '+dateLabel(p.last_seen):'No current link'}</span>
          </div>
          <p className="muted">{[p.phone,p.email].filter(Boolean).join(' · ')}</p>
          <div className="row">
            <button className="btn btn-primary" onClick={()=>generate(p)}>{p.expires||p.last_seen?'New login link':'Create login link'}</button>
            <button className="btn btn-secondary" onClick={()=>{edit(p);setLink(undefined);window.scrollTo(0,0)}}>Edit</button>
          </div>
          <details className="fold"><summary>Access · {p.jobs.length} project{p.jobs.length!==1?'s':''}</summary>
            <p className="muted">{p.jobs.map(j=>j.title).join(' · ')}</p>
            <div className="row">
              <button className="btn btn-secondary" onClick={()=>change('revoke',p,'Revoke all links and sessions for '+p.name+'?','Access revoked. A new invitation is required.')}>Revoke access</button>
              {p.jobs.length>1&&<button className="btn btn-secondary" onClick={()=>change('remove',p,'Remove this project and invalidate existing sign-in links?','Project removed. Reinvite from a remaining project.')}>Remove from job</button>}
              <button className="btn btn-secondary late" onClick={()=>change('delete',p,'Delete '+p.name+' from ALL '+p.jobs.length+' projects? Shared records will remain.','Customer deleted. Project history preserved.')}>Delete customer</button>
            </div>
          </details>
        </article>)}
        </div>
        {!!other.length&&<details className="fold card"><summary>Link an existing customer</summary>
          <select aria-label="Existing customer" value={attach} onChange={e=>setAttach(e.target.value)}><option value="">Choose a customer</option>
            {other.map(p=><option key={p.id} value={p.id}>{p.name} · {p.email||p.phone||p.jobs[0]?.title}</option>)}</select>
          {existing&&<button className="btn btn-primary" onClick={()=>change('attach',existing,'Give '+existing.name+' access to '+job.title+' alongside their other projects? This resets their sign-in.','Customer linked. Create a fresh link.')}>Link to this job</button>}
        </details>}
        <p className="muted">Customers see the job title and shared content. A link opens all jobs linked to that customer. Signing in starts a 30-day session and signs out the previous device.</p>
      </>}
      {tab==='Share'&&<>
        <p className="muted">Visible to everyone on this job. Internal records stay private.</p>
        <details className="card fold"><summary>Current update &amp; balances</summary>
          <form key={s?.modified||'empty'} onSubmit={e=>{
            e.preventDefault();const fields=getValues(e.currentTarget);
            run(()=>call('summary',{job:job.id,...fields}),'Overview published.');
          }}>
            <label>Latest update<textarea name="headline" maxLength={320} defaultValue={s?.headline||''}/></label>
            <label>Up next<input name="upcoming" maxLength={160} defaultValue={s?.upcoming||''}/></label>
            {data.automatic?<p>Balances managed by QuickBooks.</p>:<><p className="muted">Manual balances in USD. Leave blank to hide. Check against QuickBooks before publishing.</p>
            <div className="hp-pair">{(['remaining','due'] as const).map(k=><label key={k}>{k==='due'?'Currently due':'Remaining balance'}<input name={k} type="number" inputMode="decimal" min="0" step="0.01" defaultValue={s?.[k]??''}/></label>)}</div></>}
            <button className="btn btn-primary">Publish overview</button>
          </form>
        </details>
        <ProjectTools data={data} linked={!!job.qbo_customer_id} call={call} run={run}/>
        <Sharing data={data} linked={!!job.qbo_customer_id} call={call} run={run}/>
        <div className="card">
          <h3>Share with homeowners</h3>
          {!!data.templates?.length&&<>
            <label>Saved templates<select value={template?.id||''} onChange={e=>{
              const t=data.templates?.find(t=>t.id===e.target.value);setTemplate(t);choose(t?.spec.type||'visit');
            }}><option value="">Start fresh</option>{data.templates.map(t=><option key={t.id} value={t.id}>{t.title} · {t.spec.type}</option>)}</select></label>
            {template&&<button className="hp-text" onClick={()=>{
              if(confirm('Remove this template for all jobs? Existing requests will stay.'))run(async()=>{
                await call('removeTemplate',{job:job.id,item:template.id});setTemplate(undefined);
              },'Template removed.');
            }}>Remove template</button>}
          </>}
          <form onSubmit={e=>{
            e.preventDefault();const form=e.currentTarget;
            if(kind in requestNames&&!confirm('Publish this request to everyone on the job? The first response will be recorded for the project.'))return;
            run(async()=>{await share(call,job.id,form);form.reset();setTemplate(undefined);choose('visit')},'Shared with this project.');
          }}>
            <label>Type<select name="kind" value={kind} onChange={e=>{setTemplate(undefined);choose(e.target.value as Kind|RequestType)}}>{(Object.keys(types) as (Kind|RequestType)[]).filter(k=>!data.automatic||k!=='invoice').map(k=><option key={k} value={k}>{types[k]}</option>)}</select></label>
            <div key={template?.id||kind}>
              <label>{kind==='trade'?'Company name only':'Title'}<input name="title" defaultValue={template?.title} maxLength={160} required/></label>
              <label>{kind==='trade'?'Trade only · no phone or contact details':kind==='change'?'Describe the proposed work':'Details (optional)'}<textarea required={kind==='change'} name="note"  maxLength={2000}/></label>
              {kind in requestNames&&<RequestFields lines={template?.spec.fields} type={kind as RequestType}/>}
              {kind!=='trade'&&<>
                <label>{kind==='task'||kind in requestNames?'Due date (optional)':'Date'}<input type="date" name="day" required={kind==='visit'}/></label>
                <label>Photo or PDF · Up to 20 MB<input type="file" name="file" accept={accept} required={['photo','plan','permit','spec','document'].includes(kind)}/></label>
              </>}
            </div>
            <button className="btn btn-primary">{busy?'Saving…':'Share with project'}</button>
          </form>
        </div>
        <div className="card"><h3>Shared items · {data.entries.length}</h3>
          {data.entries.map(e=><article className="metric-line" key={e.id}>
            <small>{e.homeowner?'Homeowner · ':''}{e.request?requestNames[e.request.type]:labels[e.kind]} · {dateLabel(e.day||e.created)} {e.state==='done'?' · Complete':''}</small>
            <h3>{e.title}</h3>{e.note&&<p>{e.note}</p>}<Receipt entry={e} admin/>
            <div className="row"><FileLink call={call} job={job.id} entry={e}/>
              {e.request&&e.request.type!=='change'&&!data.templates?.some(t=>t.title===e.title&&JSON.stringify(t.spec)===JSON.stringify(e.request))&&
                <button className="btn btn-secondary" onClick={()=>{if(confirm('Save the title and questions or choices for all jobs? Remove any project-specific details before reuse.'))run(()=>call('saveTemplate',{job:job.id,item:e.id}),'Template saved for all jobs.')}}>Save template</button>}
              {['task','timeline'].includes(e.kind)&&e.state!=='done'&&(!e.request||e.response)&&<button className="btn btn-primary" onClick={()=>run(()=>call('complete',{job:job.id,item:e.id}),'Marked complete.')}>{e.request?'Close request':'Mark complete'}</button>}
              <button className="btn btn-secondary" onClick={()=>{if(window.confirm('Remove this item from the portal?'))run(()=>call('hide',{job:job.id,item:e.id}),'Item hidden.')}}>Unshare</button>
            </div>
          </article>)}
        </div>
      </>}
    </fieldset>}
  </div>;
}
