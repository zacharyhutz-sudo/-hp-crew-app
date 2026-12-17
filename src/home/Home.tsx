import {Timeline} from './Timeline';
import {Receipt,ResponseForm} from './Requests';
import {requestNames} from './api';
import React,{useEffect,useRef,useState} from 'react';
import {accept,Call,client,dateLabel,dollars,Entry,HomeError,labels,share,View} from './api';
import {todayNY} from '../lib/dates';
import './home.css';

const pages={
  Project:{icon:'M3 10L12 3L21 10V21H3Z M9 21V14H15V21',title:'Your project'},
  Schedule:{icon:'M4 5H20V21H4Z M4 10H20 M8 3V7 M16 3V7 M8 14H11 M14 14H16',title:'Schedule & team'},
  Money:{icon:'M5 3H19V21L15 19L12 21L9 19L5 21Z M9 8H15 M9 12H14',title:'Invoices & estimates'},
  Files:{icon:'M3 5H10L12 8H21V20H3Z M3 10H21',title:'Files & photos'},
  Tasks:{icon:'M4 4H20V20H4Z M8 12L11 15L16 9',title:'Tasks'}
};
type Page=keyof typeof pages;
function Mark(){
  return <div className="hp-mark"><svg viewBox="0 0 36 32" width="34" fill="none" stroke="currentColor" strokeWidth="3"><path d="M2 16L18 3L34 16M7 15V29H15V19H21V29H29V15"/></svg>HP Home Improvements</div>;
}
const message=(e:unknown)=>e instanceof Error?e.message:'Please try again.';
export function FileLink({entry,call,job,label='View file'}:{entry:Entry;call:Call;job:string;label?:string}){
  const [url,setUrl]=useState('');
  const [err,failed]=useState(false);
  const [busy,wait]=useState(false);
  useEffect(()=>{if(url){const timer=setTimeout(()=>setUrl(''),55000);return()=>clearTimeout(timer)}},[url]);
  if(!entry.file)return null;
  return url?<a className="btn btn-secondary" target="_blank" rel="noreferrer" href={url}>Open file ↗</a>:
    <button className="btn btn-secondary" disabled={busy} onClick={async()=>{
      wait(true);
      const tab=window.open('about:blank','_blank');
      try{
        if(tab){tab.opener=null;tab.document.title='Opening file…';}
        const file=await call<{url:string}>('download',{job,item:entry.id});
        if(tab&&!tab.closed)tab.location.replace(file.url);
        else setUrl(file.url);
      }catch{tab?.close();failed(true);}finally{wait(false);}
    }}>{busy?'Opening…':err?'Retry file':label}</button>;
}
type Props={data:View;call:Call;refresh?:()=>Promise<void>;switchJob?:(id:string)=>void;logout?:()=>void};
export function ProjectHome({data,call,refresh,switchJob,logout}:Props){
  const [page,select]=useState<Page>('Project');
  const [busy,wait]=useState(false);
  const [notice,say]=useState('');
  const [err,fail]=useState('');
  const [add,compose]=useState(false);
  const [tab,setTab]=useState('All');
  const top=useRef<HTMLDivElement>(null);
  const {entries,summary:s,job}=data;
  const tasks=entries.filter(e=>e.kind==='task');
  const needed=tasks.filter(e=>!e.homeowner&&e.state==='open').sort((a,b)=>(a.day||'9999').localeCompare(b.day||'9999'));
  const autoDates:Entry[]=(data.visits||[]).filter(day=>!entries.some(e=>e.kind==='visit'&&e.day===day)).map(day=>({
    id:'visit-'+day,kind:'visit',title:'Crew on site',day,note:null,file:false,homeowner:false,state:'open',reply:null,created:day
  }));
  const dates=[...autoDates,...entries].filter(e=>['visit','timeline'].includes(e.kind)).sort((a,b)=>(a.day||'9999').localeCompare(b.day||'9999'));
  const next=dates.find(e=>e.day&&e.day>=todayNY()&&e.state!=='done');
  const team=entries.filter(e=>e.kind==='trade');
  const trades=data.teamOn?data.trades?.filter(t=>!team.some(e=>e.title.toLowerCase()===t.company.toLowerCase()))||[]:[];
  const phases=data.phasesOn?data.phases||[]:[];
  const current=phases.find(p=>p.state==='in_progress')||phases.find(p=>p.state==='delayed');
  const balance=data.automatic?data.billing:s;
  const money=entries.filter(e=>['invoice','estimate'].includes(e.kind));
  const docs=entries.filter(e=>['permit','plan','document','photo','spec'].includes(e.kind));
  const categories=Array.from(new Set(docs.map(e=>e.kind)));
  // Store only change fingerprints on this device, never the content.
  const [updates,mark]=useState<string[]>([]);
  useEffect(()=>{
    if(!logout)return;
    const changed:string[]=[];
    const versions={Schedule:[dates,team,trades,phases,data.phasesOn&&data.target],Money:[money,balance?.due,balance?.remaining,data.billing?.rows],Files:docs,Tasks:tasks};
    try{
      for(const [section,value] of Object.entries(versions)){
        const key='hp-updates-'+job+'-'+section;
        const fingerprint=String(Array.from(JSON.stringify(value)).reduce((n,c)=>Math.imul(n^c.charCodeAt(0),16777619),2166136261));
        const before=localStorage.getItem(key);
        if(before===null||page===section)localStorage.setItem(key,fingerprint);
        else if(before!==fingerprint)changed.push(section);
      }
    }catch{/* Storage may be disabled. */}
    mark(changed);
  },[data,page]);
  const go=(key:Page)=>{
    select(key);compose(false);fail('');say('');setTab('All');top.current?.scrollIntoView({block:'start'});
  };
  const save=async(fn:()=>Promise<unknown>)=>{
    if(!refresh||busy)return;
    wait(true);fail('');say('');
    try{await fn();compose(false);say('Sent to HP.');await refresh();}
    catch(e){fail(message(e));}finally{wait(false);}
  };
  function list(items:Entry[],empty:string){
    if(!items.length)return empty?<p className="hp-empty">{empty}</p>:null;
    return items.map(e=><article key={e.id} className="hp-item">
      <div className="hp-caption">{e.request?requestNames[e.request.type]:labels[e.kind]}{e.day?' · '+dateLabel(e.day):''}{e.homeowner?' · From homeowner':''}
        {e.state==='done'?' · Complete':e.state==='submitted'?' · Sent to HP':''}</div>
      <h3>{e.title}</h3>{e.note&&<p>{e.note}</p>}
      <Receipt entry={e}/>
      <FileLink job={job} entry={e} call={call}/>
      {e.request&&e.state==='open'&&<ResponseForm entry={e} disabled={busy||!refresh}
        send={args=>save(()=>call('answer',{job,item:e.id,...args}))}/>}
      {!e.request&&e.kind==='task'&&!e.homeowner&&e.state==='open'&&
        <form onSubmit={ev=>{
          ev.preventDefault();
          const reply=String(new FormData(ev.currentTarget).get('reply')).trim();
          if(reply)save(()=>call('reply',{job,item:e.id,reply}));
        }}>
          <textarea name="reply" required aria-label={'Reply to '+e.title} maxLength={2000} placeholder="Your response" rows={2}/>
          <button className="btn btn-primary" disabled={busy||!refresh}>Send response</button>
        </form>}
    </article>);
  }
  const rows:[Page,string][]=[
    ['Schedule',next?.day?dateLabel(next.day):''],
    ['Money',data.stale?'Check status':balance?.due!=null&&balance.due>0?dollars(balance.due)+(data.automatic?' open':' due'):''],
    ['Files',docs.length?String(docs.length):''],
    ['Tasks',needed.length?needed.length+' open':'']
  ];
  return <div className="hp-home" ref={top}>
    <header><Mark/>{logout&&<button disabled={busy} className="hp-text" onClick={logout}>Sign out</button>}</header>
    {page==='Project'?<>
      {(data.jobs?.length||0)>1&&<select aria-label="Choose project" value={job} onChange={e=>switchJob?.(e.target.value)}>
        {data.jobs?.map(j=><option key={j.id} value={j.id}>{j.title}</option>)}
      </select>}
      <div className="hp-summary">
        <div className="hp-caption">Your project</div><h1>{data.title}</h1>
        {current&&<div className="hp-route">{current.state==='delayed'?'Delayed':'In progress'} · {current.title}</div>}
        {s?.headline&&<p>{s.headline}</p>}
        {(s?.upcoming||next)&&<div className="hp-next"><b>Up next</b>{s?.upcoming||[next?.title,next?.day&&dateLabel(next.day)].join(' · ')}</div>}
      </div>
      {needed.length>0&&<button className="hp-need" onClick={()=>go('Tasks')}>
        <span><small>Needs your input</small>{needed[0].title}</span><span>Review →</span>
      </button>}
      <div className="hp-menu">{rows.map(([k,hint])=>
        <button type="button" key={k} onClick={()=>go(k)}>
          <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={pages[k].icon}/></svg>
          <span>{pages[k].title} {updates.includes(k)&&<em>New</em>}</span><small>{hint}</small><b>›</b>
        </button>)}</div>
      {err&&<p role="alert">{err}</p>}
      <button className="hp-text hp-upload"  onClick={()=>{go('Files');compose(true)}}>＋ Add a photo or document</button>
      {logout&&data.hasEmail&&(data.emailReady||data.alerts)&&<button disabled={busy} className="hp-text hp-alert-pref" onClick={async()=>{
        wait(true);fail('');
        try{await call('alerts',{job,enabled:data.alerts?'no':'yes'});await refresh?.();}
        catch(e){fail(message(e));}finally{wait(false);}
      }}>{data.alerts?'Turn off project emails':'Email me about project updates'}</button>}
    </>:<>
      <button className="hp-text" disabled={busy} onClick={()=>go('Project')}>← {data.title}</button>
      <h1>{pages[page].title}</h1>
      {err&&<p role="alert">{err}</p>}{notice&&<p role="status">{notice}</p>}
      {page==='Schedule'&&<>
        <Timeline data={data} file={(entry,label)=><FileLink entry={entry} label={label} call={call} job={job}/>} photos={()=>{go('Files');setTab('photo')}}/>
        {list(dates,phases.length||data.target&&data.phasesOn?'':'No dates shared yet.')}
        {(!!team.length||!!trades.length)&&<><h2>On your project</h2>{list(team,'')}
          {trades.map((t,i)=><article className="hp-item" key={i}><div className="hp-caption">{t.trade}</div><h3>{t.company}</h3></article>)}</>}
      </>}
      {page==='Money'&&<>
        {data.stale&&<p role="status">Showing the last available amounts. Confirm with HP before paying.</p>}
        {balance&&(balance.due!=null||balance.remaining!=null)&&<section className="hp-item">
          {balance.due!=null&&<div className="hp-total">{data.automatic?'Open invoices':'Currently due'} <strong>{dollars(balance.due)}</strong></div>}
          {balance.remaining!=null&&<div className="hp-total">Remaining balance <strong>{dollars(balance.remaining)}</strong></div>}
          <small>Updated {new Date(balance.modified).toLocaleDateString()}</small>
        </section>}
        {data.automatic&&!data.billing&&<p>Balances are temporarily unavailable.</p>}
        {data.billing?.rows.map((i,index)=><details key={index} className="hp-item">
          <summary>Invoice #{i.number} · {i.due?dollars(i.due)+' open':'No balance'}</summary>
          <p>{dateLabel(i.day)} · {dollars(i.total)}</p>
          {i.due>0&&i.dueDate&&<p>Due {dateLabel(i.dueDate)}</p>}
          {i.total>i.due&&<p>Payments &amp; credits · {dollars(i.total-i.due)}</p>}
          {i.history.map((h,n)=><div key={n} className="hp-total"><small>{dateLabel(h.day)}</small>{dollars(h.amount)}</div>)}
        </details>)}
        {list(money,data.automatic?'':'No invoices or estimates shared yet.')}
      </>}
      {(page==='Files'||page==='Tasks')&&<>
        <button className="btn btn-primary" disabled={busy} onClick={()=>compose(!add)}>
          {add?'Cancel':page==='Tasks'?'+ Request a task':'+ Add file or photo'}
        </button>
        {add&&<form className="hp-item" onSubmit={ev=>{
          ev.preventDefault();const form=ev.currentTarget;save(()=>share(call,job,form));
        }}>
          {page==='Files'?<>
            <label>Type<select name="kind"><option value="photo">Photo</option><option value="spec">Appliance specs</option><option value="document">Document</option></select></label>
            <label>Photo or PDF · Up to 20 MB<input type="file" name="file" accept={accept} required/></label>
          </>:<input type="hidden" name="kind" value="task"/>}
          <label>{page==='Files'?'Caption (optional)':'What do you need?'}<input name="title" required={page==='Tasks'} maxLength={160}/></label>
          <p className="muted">Shared with HP and everyone on this project.</p>
          <button className="btn btn-primary" disabled={busy||!refresh}>{busy?'Sending…':'Share'}</button>
        </form>}
        {page==='Tasks'?list([...needed,...tasks.filter(e=>!needed.includes(e))],'No tasks right now.'):
          <>
            {categories.length>1&&<select aria-label="Filter files" value={tab} onChange={e=>setTab(e.target.value)}>
              <option value="All">All files</option>{categories.map(k=><option value={k} key={k}>{labels[k]}</option>)}
            </select>}
            {list(docs.filter(e=>tab==='All'||e.kind===tab),'No files shared yet.')}
          </>}
      </>}
    </>}
  </div>;
}

const request=client();
export default function Home(){
  const [invite,setInvite]=useState(()=>new URLSearchParams(location.hash.slice(1)).get('invite')||'');
  const [view,setView]=useState<View|null>(null);
  const [busy,wait]=useState(false);
  const [err,fail]=useState('');
  const [signedOut,exit]=useState(false);
  const version=useRef(0);
  async function load(job?:string,quiet=false){
    const id=++version.current;
    if(!quiet)wait(true);
    fail('');
    try{
      const data=await request<View>('view',job?{job}:{});
      if(version.current===id)setView(data);
    }catch(e){
      if(version.current!==id)return;
      if(!quiet||(e instanceof HomeError&&[401,403].includes(e.status)))setView(null);
      fail(message(e));
    }finally{if(id===version.current)wait(false);}
  }
  useEffect(()=>{
    document.title='My project · HP Home Improvements';
    if(invite)history.replaceState({},'',location.pathname);
    else load();
    const followLink=()=>{if(location.hash.startsWith('#invite='))location.reload();};
    window.addEventListener('hashchange',followLink);
    return ()=>window.removeEventListener('hashchange',followLink);
  },[]);
  useEffect(()=>{
    if(!view)return;
    const refresh=()=>{if(!document.hidden)load(view.job,true);};
    window.addEventListener('focus',refresh);
    const timer=setInterval(refresh,60000);
    return ()=>{window.removeEventListener('focus',refresh);clearInterval(timer);};
  },[view?.job]);
  const enter=async()=>{
    wait(true);fail('');
    try{await request('redeem',{invite});setInvite('');await load();}
    catch(e){fail(message(e));wait(false);}
  };
  const logout=async()=>{
    version.current++;wait(true);
    try{await request('logout');version.current++;setView(null);exit(true);fail('');}
    catch{fail('Could not sign out. Please retry.');}finally{wait(false);}
  };
  return <main className="hp-background">
    {view&&err&&<p role="alert">{err}</p>}
    {view&&!busy?<ProjectHome key={view.job} data={view} call={request} logout={logout} switchJob={load} refresh={()=>load(view.job,true)}/>:
      <div className="hp-home hp-welcome"><Mark/>
        <h1>{signedOut?'Signed out':busy?'Opening your project…':invite?'Welcome home':'Your project'}</h1>
        {err&&<p role="alert">{err}</p>}
        {!busy&&invite&&<><p>Open your private project on this device.</p><button className="btn btn-primary btn-block" onClick={enter}>Open my project →</button></>}
        {!busy&&!invite&&!signedOut&&<button className="btn btn-secondary" onClick={()=>load()}>Try again</button>}
      </div>}
  </main>;
}
