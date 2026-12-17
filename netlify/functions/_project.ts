import type {SupabaseClient} from '@supabase/supabase-js';
import {getFreshAccessToken,getQboConfig} from './_qbo';
import {createHash} from 'node:crypto';

type Estimate={Id:string;DocNumber?:string;TxnDate:string;CustomerRef:{value:string;name?:string};TotalAmt:number;CurrencyRef?:{value:string};TxnStatus?:string};
// Fetch again on publish. Only the displayed summary crosses into the portal.
export async function estimates(admin:SupabaseClient,job:string){
 const {data,error}=await admin.from('jobs').select('qbo_customer_id,qbo_estimate_id').eq('id',job).single();
 const customer=data?.qbo_customer_id;
 if(error||!customer||!/^\d+$/.test(customer))throw Error('mapping');
 const {apiBase,env}=getQboConfig();
 const {accessToken,realmId}=await getFreshAccessToken(admin);
 const list=[];
 for(let start=1;start<=2000;start+=500){
   const query="SELECT * FROM Estimate WHERE CustomerRef = '"+customer+"' ORDERBY TxnDate DESC STARTPOSITION "+start+" MAXRESULTS 500";
   const res=await fetch(apiBase+'/'+realmId+'/query?minorversion=75&query='+encodeURIComponent(query),{
     headers:{Authorization:'Bearer '+accessToken,Accept:'application/json'},signal:AbortSignal.timeout(8000)});
   if(!res.ok)throw Error('query');
   const result=(await res.json()).QueryResponse;
   if(!result)throw Error('query');
   const rows:Estimate[]=result.Estimate||[];
   for(const i of rows){
     if(i.CustomerRef?.value!==customer||!i.Id||!Number.isFinite(i.TotalAmt)||!i.TxnDate)throw Error('mapping');
     const key=createHash('sha256').update([env,realmId,customer,i.Id].join('/')).digest('hex');
     const title='Estimate #'+(i.DocNumber||i.Id);
     const note=new Intl.NumberFormat('en-US',{style:'currency',currency:i.CurrencyRef?.value||'USD'}).format(i.TotalAmt)+(i.TxnStatus?' · '+i.TxnStatus:'');
     const version=createHash('sha256').update(JSON.stringify([key,title,note,i.TxnDate])).digest('hex');
     list.push({key,version,title,note,day:i.TxnDate,customer,name:i.CustomerRef.name,linked:data.qbo_estimate_id===i.Id});
   }
   if(rows.length<500)break;
 }
 return list.sort((a,b)=>Number(b.linked)-Number(a.linked));
}

export const emailReady=()=>Boolean(process.env.RESEND_API_KEY&&process.env.HP_ALERT_FROM&&/^https:\/\/[^/]+\/?$/.test(process.env.HP_PORTAL_ORIGIN||''));
export async function deliver(admin:SupabaseClient){
 if(!emailReady())return;
 const {data,error}=await admin.rpc('hp_home_mail',{ack:null});
 if(error)throw Error('queue unavailable');
 for(const row of data){
   const {id,recipient,office}=row;
   if(!/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(recipient))continue;
   const base=process.env.HP_PORTAL_ORIGIN!.replace(/\/$/,'');
   const body={
     from:process.env.HP_ALERT_FROM,to:[recipient],
     subject:office?'HP Crew · New customer activity':'HP Home Improvements · Project update',
     text:(office?'Open the customer inbox to review a new submission.':'Your project has an update. Open the portal on your signed-in device. If needed, request a fresh sign-in link from HP.')+
       '\n\n'+base+(office?'/':'/home')+'\n\nManage email alerts in your project settings.'
   };
   const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,
     'Content-Type':'application/json','Idempotency-Key':'hp-'+id},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
   if(res.ok)await admin.rpc('hp_home_mail',{ack:id});
   else console.error('Project alert delivery failed',res.status);
 }
}
