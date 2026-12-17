import React from 'react';
import {View,dateLabel,Entry} from './api';

export function Timeline({data,photos,file}:{data:View;photos:()=>void;file:(e:Entry,label:string)=>React.ReactNode}){
 const phases=data.phases||[];
 if(!data.phasesOn||(!phases.length&&!data.target))return null;
 const done=phases.filter(p=>p.state==='done').length;
 const count=data.entries.filter(e=>e.kind==='photo'&&!e.homeowner).length;
 return <section className="hp-item hp-timeline">
   <div className="hp-total"><strong>Project timeline</strong>{!!phases.length&&<small>{done} of {phases.length} complete</small>}</div>
   {data.target&&<p>Target finish · {dateLabel(data.target)}</p>}
   {!!phases.length&&<progress value={done} max={phases.length} aria-label="Phases completed"/>}
   <ol>{phases.map((p,i)=><li key={i} className={'hp-phase '+p.state}>
     <span aria-hidden="true">{p.state==='done'?'✓':p.state==='delayed'?'!':''}</span>
     <div><small>{p.state==='done'?'Complete':p.state==='in_progress'?'In progress':p.state==='delayed'?'Delayed':'Upcoming'}</small>
       <strong>{p.title}</strong>
       {(p.start||p.end)&&<div>{p.start?dateLabel(p.start):'Through'}{p.end&&p.end!==p.start&&(p.start?' – ':' ')+dateLabel(p.end)}</div>}
       {p.photos.map((id,n)=>{
         const e=data.entries.find(item=>item.id===id);
         return e?<div key={id}>{file(e,'View photo '+(n+1))}</div>:null;
       })}
     </div>
   </li>)}</ol>
   {!!count&&<button className="hp-text" onClick={photos}>Progress photos ({count}) →</button>}
 </section>;
}
