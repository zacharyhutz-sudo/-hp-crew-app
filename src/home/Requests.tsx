import React from 'react';
import {Args,dollars,Entry,RequestType} from './api';

export function RequestFields({type,lines}:{type:RequestType;lines?:string[]}){
 if(type==='change')return <>
   <label>Price change in USD<input name="amount" required type="number" step="0.01" min="-999999999.99" max="999999999.99" placeholder="Enter a negative amount for a credit"/></label>
   <label>Schedule impact<input name="impact" required maxLength={160} placeholder="For example, adds two working days"/></label>
   <small>Enter 0 for no price change. Approval records a decision only. Update the contract and QuickBooks separately.</small>
 </>;
 const form=type==='form';
 return <label>{form?'Questions · one per line':'Material options · one per line'}
   <textarea name="fields" defaultValue={lines?.join('\n')} required rows={4} maxLength={1000} placeholder={form?'What is the appliance model?\nWhat finish did you choose?':'Brushed nickel\nMatte black\nPolished chrome'}/>
   <small>{form?'1–8 required questions':'2–8 choices, one selection'} · 120 characters each</small>
 </label>;
}
function price(n:number){
 return n===0?'No price change':n>0?'Adds '+dollars(n):'Credit of '+dollars(-n);
}
export function Receipt({entry:e,admin=false}:{entry:Entry;admin?:boolean}){
 const spec=e.request;
 const result=e.response;
 if(!spec)return e.reply?<p>Response · {e.reply}</p>:null;
 return <div className="hp-receipt">
   {spec.type==='change'&&<div className="hp-terms"><b>{price(spec.amount)}</b><div>{spec.impact}</div></div>}
   {result&&<>
     {spec.type==='form'?spec.fields.map((label,i)=><div key={i}><strong>{label}</strong><p>{result.values[i]}</p></div>):
       <strong className={result.values[0]==='Decline'?'hp-declined':''}>{e.reply}</strong>}
     {result.comment&&<p>{result.comment}</p>}
     {e.submitted&&<small>{e.respondent&&e.respondent+' · '}{new Date(e.submitted).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/New_York'})} ET</small>}
   </>}
   {admin&&!result&&spec.type!=='change'&&<ul>{spec.fields.map(v=><li key={v}>{v}</li>)}</ul>}
 </div>;
}
export function ResponseForm({entry,disabled,send}:{entry:Entry;disabled:boolean;send:(args:Args)=>void}){
 const spec=entry.request!;
 const change=spec.type==='change';
 return <form className="hp-request" onSubmit={event=>{
   event.preventDefault();
   const form=new FormData(event.currentTarget);
   const values=form.getAll('answer').map(v=>String(v).trim());
   if(change&&!window.confirm((values[0]==='Approve'?'Approve':'Decline')+' “'+entry.title+'”?\n'+price(spec.amount)+' · '+spec.impact+'\nThis records the decision for everyone on this project.'))return;
   send({answers:JSON.stringify(values),confirm:change?values[0]:'',comment:String(form.get('comment')||'').trim()});
 }}>
   {spec.type==='form'?spec.fields.map((v,i)=><label key={i}>{v}<textarea rows={2} name="answer" required maxLength={500}/></label>):
   <fieldset><legend>{change?'Your decision':'Choose one'}</legend>
     {(spec.type==='change'?['Approve','Decline']:spec.fields).map(v=>
       <label className="hp-option" key={v}><input type="radio" name="answer" required value={v}/>{v}</label>)}
   </fieldset>}
   {spec.type!=='form'&&<label>Comment (optional)<textarea rows={2} name="comment" maxLength={500}/></label>}
   <small>One response per project. Everyone on this project can see it.</small>
   <button className="btn btn-primary" disabled={disabled}>{change?'Confirm decision':spec.type==='form'?'Submit form':'Send selection'}</button>
 </form>;
}
