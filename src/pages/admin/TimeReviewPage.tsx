import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLang } from '../../i18n/LanguageContext';
import { TimeEntry, CorrectionRequest } from '../../types/database';
import { todayNY, getPayWeekRange, shiftDate, formatShortDate, formatTimeNY, computeNetHours, computeBreakMinutes, TZ } from '../../lib/dates';
import { useFilter } from '../../lib/viewState';

type Filter = 'pending'|'issues'|'approved';
type Action = {kind:'edit'|'reopen'|'approve'|'resolve'; rows:TimeEntry[]; request?:CorrectionRequest};
const fields = '*, profiles!employee_id(id, full_name), jobs(id, job_number, title), time_breaks(*)';
const total = (rows:TimeEntry[]) => rows.reduce((sum,row)=>sum+computeNetHours(row),0).toFixed(2);
const eastern = (iso:string|null) => iso ? new Intl.DateTimeFormat('sv-SE',{
  timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
}).format(new Date(iso)).replace(' ','T') : '';

export function TimeReviewPage({shortcut,fromOverview,onChange}:{shortcut:boolean;fromOverview:boolean;onChange:()=>void}) {
  const {lang,t}=useLang();
  const L=(en:string,es:string)=>lang==='es'?es:en;
  const [date,setDate]=useFilter('reviewDate',todayNY());
  const [filter,setFilter]=useFilter<Filter>('reviewFilter','pending');
  const [byDay,group]=useFilter('reviewDay',false);
  const [rows,setRows]=useState<TimeEntry[]>([]);
  const [requests,setRequests]=useState<CorrectionRequest[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,say]=useState('');
  const [action,setAction]=useState<Action|null>(null);
  const [revision,refresh]=React.useReducer((n:number)=>n+1,0);
  const dialog=useRef<HTMLDialogElement>(null);
  const anchor=useRef<{id:string;top:number}|null>(null);
  const range=getPayWeekRange(date);
  const today=todayNY();
  const name=(e:TimeEntry)=>e.profiles?.full_name || L('Unknown worker','Sin nombre');
  const job=(e:TimeEntry)=>e.jobs?'#'+e.jobs.job_number+' · '+e.jobs.title:t('unassignedJob');
  const day=(e:TimeEntry)=>formatShortDate(e.work_date,lang)+' '+e.work_date.slice(0,4);
  const time=(e:TimeEntry)=>formatTimeNY(e.clock_in_at,lang)+' – '+formatTimeNY(e.clock_out_at,lang);
  const reason=t('auditReasonPrompt');

  useEffect(()=>{
    if(shortcut)setFilter('issues');
    else if(fromOverview){setDate(todayNY());setFilter('pending');}
  },[shortcut,fromOverview]);
  useEffect(()=>{
    if(action) dialog.current?.showModal();
    else dialog.current?.close();
  },[action]);
  useEffect(()=>{
    if(!notice) return;
    const timer=setTimeout(()=>say(''),3500);
    return ()=>clearTimeout(timer);
  },[notice]);
  useEffect(()=>{
    let current=true;
    async function load(){
      setLoading(true);
      setError('');
      try {
        const c=await supabase.from('correction_requests').select('*').eq('status','open').throwOnError();
        const corrections=(c.data||[]) as CorrectionRequest[];
        const ids=Array.from(new Set(corrections.map(r=>r.time_entry_id)));
        const conditions=[
          'and(work_date.gte.'+range.start+',work_date.lte.'+range.end+')',
          'and(clock_out_at.is.null,work_date.lt.'+today+')','status.eq.returned'
        ];
        if(ids.length) conditions.push('id.in.('+ids.join(',')+')');
        const found:TimeEntry[]=[];
        for(let offset=0;;offset+=500){
          const {data}=await supabase.from('time_entries').select(fields).or(conditions.join(','))
            .order('work_date',{ascending:false}).order('id').range(offset,offset+499).throwOnError();
          found.push(...(data||[]) as TimeEntry[]);
          if(!data || data.length<500) break;
        }
        if(current){setRequests(corrections);setRows(found);}
      } catch {
        if(current){setRows([]);setError(L('Could not refresh time. Retry before continuing.','No se pudo actualizar. Vuelve a intentarlo.'));}
      } finally { if(current) setLoading(false); }
    }
    load();
    return ()=>{current=false;};
  },[range.start,range.end,revision,today,lang]);
  React.useLayoutEffect(()=>{
    if(!loading && anchor.current){
      const {id,top}=anchor.current;
      const node=document.getElementById(id);
      if(node) window.scrollBy(0,node.getBoundingClientRect().top-top);
      anchor.current=null;
    }
  },[rows,loading]);

  const corrections=(e:TimeEntry)=>requests.filter(c=>c.time_entry_id===e.id);
  const problem=(e:TimeEntry)=>!!corrections(e).length || e.status==='returned' ||
    (!e.clock_out_at && e.work_date<today) || !!(e.clock_out_at && (
      new Date(e.clock_out_at)<=new Date(e.clock_in_at) || new Date(e.clock_out_at).getTime()>Date.now() ||
      e.time_breaks?.some(b=>!b.break_end_at || new Date(b.break_start_at)<new Date(e.clock_in_at) ||
        new Date(b.break_end_at)>new Date(e.clock_out_at!))));
  const week=rows.filter(e=>e.work_date>=range.start && e.work_date<=range.end);
  const lists={
    pending:week.filter(e=>!problem(e)&&e.status==='pending'&&e.clock_out_at),
    issues:rows.filter(problem),
    approved:week.filter(e=>e.status==='approved'&&!problem(e))
  };
  const active=week.filter(e=>!e.clock_out_at&&!problem(e));
  const labels={pending:t('statusPending'),issues:L('Issues','Revisar'),approved:t('statusApproved')};
  const groups=new Map<string,TimeEntry[]>();
  for(const row of lists[filter]){
    const key=byDay?row.work_date:row.employee_id;
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(row);
  }
  function remember(removed:TimeEntry[]){
    const cards=Array.from(document.querySelectorAll<HTMLElement>('[data-shift]'));
    const first=cards.findIndex(card=>card.id===removed[0].id);
    const next=cards.slice(first+1).find(card=>!removed.some(e=>e.id===card.id));
    if(next && first>=0 && cards[first].getBoundingClientRect().top>0) anchor.current={id:next.id,top:cards[first].getBoundingClientRect().top};
  }
  async function save(a:Action,form?:FormData){
    if(busy||loading) return;
    setBusy(true);setError('');say('');
    const e=a.rows[0];
    const why=String(form?.get('reason')||'').trim();
    try {
      if(a.kind==='approve'){
        const p_entries=a.rows.map(({id,employee_id,job_id,clock_in_at,clock_out_at,time_breaks})=>({
          id,employee_id,job_id,clock_in_at,clock_out_at,
          time_breaks:[...(time_breaks||[])].sort((x,y)=>x.id.localeCompare(y.id))
        }));
        await supabase.rpc('approve_reviewed_shifts',{p_entries}).throwOnError();
      } else if(a.kind==='edit'){
        const start=String(form?.get('start')),end=String(form?.get('end'));
        await supabase.rpc('correct_reviewed_shift',{p_id:e.id,p_reason:why,
          p_before_in:e.clock_in_at,p_before_out:e.clock_out_at,
          p_start:start===eastern(e.clock_in_at)?null:start,p_end:end===eastern(e.clock_out_at)?null:end
        }).throwOnError();
      } else if(a.kind==='reopen'){
        await supabase.rpc('reopen_time_entry',{p_entry_id:e.id,p_reason:why}).throwOnError();
      } else {
        await supabase.from('correction_requests').update({status:'resolved',resolved_at:new Date().toISOString()})
          .eq('id',a.request!.id).eq('status','open').select('id').single().throwOnError();
      }
      remember(a.rows);
      setAction(null);
      say(name(e)+' · '+(a.kind==='approve'?t('statusApproved')+' '+total(a.rows)+' h':L('Saved','Guardado')));
      setLoading(true);refresh();onChange();
    } catch(err){
      setError(L('Could not confirm the change. ','No se pudo confirmar el cambio. ')+
        (err instanceof Error?err.message:L('Refresh and retry.','Actualiza e inténtalo de nuevo.')));
    } finally {setBusy(false);}
  }
  const locked=busy||loading;
  const current=action?.rows[0];
  const edit=L('Edit','Editar');
  const resolve=L('Mark resolved','Marcar resuelta');
  const act=(e:TimeEntry)=> <div className="shift-actions">
    {e.status==='approved' ? <button className="btn btn-secondary" onClick={()=>setAction({kind:'reopen',rows:[e]})}>{t('reopenEntry')}</button> :
      <>
        {filter==='pending' && <button className="btn btn-primary" onClick={()=>save({kind:'approve',rows:[e]})}>
          {t('approveEntry')} · {computeNetHours(e).toFixed(2)} h
        </button>}
        <button className="btn btn-secondary" onClick={()=>setAction({kind:'edit',rows:[e]})}>
          {filter==='issues'?L('Review & correct','Revisar y corregir'):edit}
        </button>
      </>}
  </div>;
  return <div className="review">
    {notice && <div role="status" className="toast">{notice}</div>}
    {error && !action && <div className="alert alert-error" role="alert">{error} <button className="btn btn-secondary" onClick={()=>refresh()}>{L('Retry','Reintentar')}</button></div>}
    <fieldset disabled={locked || !!error} aria-busy={locked}>
      <section className="card review-controls">
        <div className="week-picker">
          <button className="btn btn-secondary" aria-label={L('Previous week','Semana anterior')} onClick={()=>{setDate(shiftDate(date,-7));if(filter==='issues')setFilter('pending');}}>‹</button>
          <button className="week-label" onClick={()=>{setDate(today);setFilter('pending');}}>
            <small>{t('payWeek')} · {range.start.slice(0,4)}</small>
            <strong>{formatShortDate(range.start,lang)} – {formatShortDate(range.end,lang)}</strong>
            {getPayWeekRange(today).start!==range.start && <span>{L('Back to this week','Volver a esta semana')}</span>}
          </button>
          <button className="btn btn-secondary" aria-label={L('Next week','Semana siguiente')} onClick={()=>{setDate(shiftDate(date,7));if(filter==='issues')setFilter('pending');}}>›</button>
        </div>
        <div className="review-tabs">{(['pending','issues','approved'] as const).map(k=>
          <button key={k} aria-pressed={filter===k} onClick={()=>setFilter(k)}>{labels[k]} <b>{lists[k].length}</b></button>)}</div>
        <div className="row between">
          <div className="muted">{filter==='issues'?L('Issues across all weeks','Todas las semanas'):total(lists[filter])+' h · '+labels[filter]}</div>
          <select aria-label={L('Group by','Agrupar por')} value={byDay?'date':'person'} onChange={e=>group(e.target.value==='date')}>
            <option value="person">{L('By worker','Por persona')}</option><option value="date">{L('By date','Por fecha')}</option>
          </select>
        </div>
      </section>
      {loading&&!rows.length && <div className="card skeleton" role="status">{t('loading')}</div>}
      {!loading&&!error&&!groups.size && <div className="card muted">{filter==='issues'?L('No outstanding issues.','No hay incidencias.'):L('No entries in this view.','No hay registros en esta vista.')}</div>}
      {Array.from(groups,([key,items])=><section className="review-group" key={key}>
        <div className="row between group-title"><strong>{byDay?day(items[0]):name(items[0])}</strong>
          {filter!=='issues' && <b>{total(items)} h</b>}</div>
        {!byDay && filter==='pending' && items.length>1 &&
          <button className="btn btn-secondary btn-block batch" onClick={()=>setAction({kind:'approve',rows:items})}>
            {L('Review all','Revisar todos')} · {items.length} {L('shifts','turnos')}</button>}
        <div className="shift-head" aria-hidden="true"><span>{byDay?L('Worker / job','Persona / obra'):L('Date / job','Fecha / obra')}</span><span>{L('Eastern time / net hours','Hora del Este / horas netas')}</span><span>{L('Action','Acción')}</span></div>
        <div className="shift-list">{items.map(e=>
          <article key={e.id} id={e.id} data-shift="" className="shift">
            <div><div className="row between"><strong>{byDay?name(e):day(e)}</strong>
              {filter==='issues' && <span className="badge badge-warn">{!e.clock_out_at?t('missingClockOuts'):corrections(e).length?t('openCorrections'):t('statusReturned')}</span>}
            </div><div className="muted">{job(e)}</div></div>
            <div className="row between"><div>{time(e)}<div className="muted">{e.time_breaks?.some(b=>!b.break_end_at)?t('onBreak'):computeBreakMinutes(e.time_breaks)+' min '+t('breakShort')}</div></div>
              <b>{e.clock_out_at?computeNetHours(e).toFixed(2)+' h':'—'}</b></div>
            {act(e)}
            {corrections(e).map(c=><div className="request" key={c.id}>{c.reason}
              <button className="btn btn-secondary" onClick={()=>setAction({kind:'resolve',rows:[e],request:c})}>{resolve}</button></div>)}
          </article>)}</div>
      </section>)}
      {active.length>0 && filter==='pending' && <section className="card"><h3>{t('clockedInNow')}</h3>
        {active.map(e=><p key={e.id}>{name(e)} · {formatTimeNY(e.clock_in_at,lang)} · {job(e)}</p>)}</section>}
    </fieldset>
    <dialog ref={dialog} aria-labelledby="action-title" onCancel={event=>{event.preventDefault();if(!busy){setAction(null);if(error)refresh();setError('');}}}>
      {current && action && <form key={action.kind+current.id} onSubmit={ev=>{ev.preventDefault();save(action,new FormData(ev.currentTarget));}}>
        <h2 id="action-title">{name(current)}</h2>
        {action.rows.map(e=><p key={e.id}>{day(e)} · {job(e)}<br/>{time(e)} {e.clock_out_at?' · '+computeNetHours(e).toFixed(2)+' h':''}</p>)}
        {action.request && <p>{action.request.reason}</p>}
        {action.kind==='edit' && <>
          <p className="muted">{L('Eastern time. Saving returns this shift to pending.','Hora del Este. Al guardar queda pendiente.')}</p>
          <div className="field"><label>{L('Clock in','Entrada')}<input name="start" type="datetime-local" required defaultValue={eastern(current.clock_in_at)}/></label></div>
          <div className="field"><label>{L('Clock out','Salida')}<input name="end" type="datetime-local" required defaultValue={eastern(current.clock_out_at)}/></label></div>
        </>}
        {(action.kind==='edit'||action.kind==='reopen') && <div className="field"><label>{reason}<textarea required name="reason" minLength={3}/></label></div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <div className="shift-actions">
          <button disabled={busy} className="btn btn-primary">{busy?t('loading'):action.kind==='approve'?t('approveEntry')+' · '+total(action.rows)+' h':action.kind==='resolve'?resolve:action.kind==='reopen'?t('reopenEntry'):t('save')}</button>
          <button disabled={busy} type="button" className="btn btn-secondary" onClick={()=>{setAction(null);if(error)refresh();setError('');}}>{t('cancel')}</button>
        </div>
      </form>}
    </dialog>
  </div>;
}
