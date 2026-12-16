import type {SupabaseClient} from '@supabase/supabase-js';
import {getFreshAccessToken,getQboConfig} from './_qbo';

type Config={known?:string[];job:string;realm:string|null;customer:string;saved:string|null;ids:string[]|null;contract:number|null;revision:string|null};
type Tx={Id:string;DocNumber?:string;TxnDate:string;DueDate?:string;CustomerRef:{value:string;name?:string};CurrencyRef?:{value:string};TotalAmt:number;Balance:number;
 Line?:{Amount:number;LinkedTxn?:{TxnType:string;TxnId:string}[]}[]};
async function rpc(admin:SupabaseClient,action:string,args:object){
 const {data,error}=await admin.rpc('hp_billing',{action,args});
 if(error)throw Error(error.message);
 return data;
}
const cents=(n:number)=>{
 if(typeof n!=='number'||!Number.isFinite(n)||n<0)throw Error('amount');
 return Math.round(n*100);
};
export function summarize(invoices:Tx[],payments:Tx[],ids:string[],contract:number|null){
 const selected=invoices.filter(x=>ids.includes(x.Id));
 if(!ids.length||selected.length!==ids.length||new Set(selected.map(i=>i.Id)).size!==ids.length)throw Error('missing');
 let open=0,applied=0;
 const rows=selected.map(i=>{
   const total=cents(i.TotalAmt),due=cents(i.Balance);
   if(due>total||i.CurrencyRef&&i.CurrencyRef.value!=='USD')throw Error('amount');
   open+=due;applied+=total-due;
   const history=payments.flatMap(p=>(p.Line||[]).filter(l=>l.LinkedTxn?.length===1&&l.LinkedTxn[0].TxnType==='Invoice'&&l.LinkedTxn[0].TxnId===i.Id&&l.Amount>0)
     .map(l=>({day:p.TxnDate,amount:cents(l.Amount)/100})));
   return {number:i.DocNumber||i.Id,day:i.TxnDate,dueDate:i.DueDate,total:total/100,due:due/100,history};
 });
 const balance=contract!=null&&contract>0?cents(contract)-applied:null;
 return {rows,due:open/100,applied:applied/100,remaining:balance!==null&&balance>=open?balance/100:null,modified:new Date().toISOString()};
}
export async function billing(admin:SupabaseClient,op:string,body:Record<string,string>){
 if(op==='billingStop')return rpc(admin,'stop',{job:body.job});
 const auto=op==='scheduled';
 const config:Config=await rpc(admin,auto?'next':'config',auto?{}:{job:body.job});
 if(!config.job)return {};
 const {job,customer,revision}=config;
 try{
   if(!/^\d+$/.test(customer))throw Error('mapping');
   const {apiBase,env}=getQboConfig();
   const {accessToken,realmId}=await getFreshAccessToken(admin);
   const realm=env+'-'+realmId;
   if(config.ids&&(config.realm!==realm||customer!==config.saved))throw Error('mapping');
   if(op==='billingSave'&&(body.realm!==realm||body.customer!==customer))throw Error('mapping');
   async function query(type:'Invoice'|'Payment'){
     const rows:Tx[]=[];
     for(let start=1;start<=5000;start+=500){
       const q="SELECT * FROM "+type+" WHERE CustomerRef = '"+customer+"' ORDERBY TxnDate DESC STARTPOSITION "+start+" MAXRESULTS 500";
       const res=await fetch(apiBase+'/'+realmId+'/query?minorversion=75&query='+encodeURIComponent(q),{
         headers:{Authorization:'Bearer '+accessToken,Accept:'application/json'},signal:AbortSignal.timeout(8000)});
       if(!res.ok)throw Error('query');
       const result=(await res.json()).QueryResponse;
       if(!result)throw Error('query');
       const batch:Tx[]=result[type]||[];
       if(batch.some(x=>x.CustomerRef?.value!==customer))throw Error('mapping');
       rows.push(...batch);
       if(batch.length<500)return rows;
     }
     throw Error('limit');
   }
   const invoices=await query('Invoice');
   if(op==='billingList')return {realm,customer,name:invoices[0]?.CustomerRef.name,ids:config.ids||[],
     invoices:invoices.map(i=>({id:i.Id,number:i.DocNumber||i.Id,day:i.TxnDate,total:i.TotalAmt,due:i.Balance}))};
   const ids=op==='billingSave'?[...new Set(body.ids.split(','))]:config.ids||[];
   const snapshot=summarize(invoices,await query('Payment'),ids,config.contract);
   const known=op==='billingSave'?invoices.map(i=>i.Id):config.known||ids;
   const hasNew=invoices.some(i=>!known.includes(i.Id));
   return await rpc(admin,'save',{job,revision,realm,customer,ids,snapshot,known,hasNew});
 }catch(e){
   if(auto||op==='billingRefresh')await rpc(admin,'failed',{job,revision});
   throw e;
 }
}
