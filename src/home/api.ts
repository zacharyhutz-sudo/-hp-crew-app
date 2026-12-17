export const labels={
  visit:'Scheduled visit',timeline:'Milestone',trade:'Contractor',task:'Task',
  invoice:'Invoice',estimate:'Estimate',plan:'Plan',permit:'Permit',document:'Document',
  photo:'Photo',spec:'Appliance specs'
};
export type Kind=keyof typeof labels;
export const requestNames={form:'Customer form',selection:'Material selection',change:'Change order'};
export type RequestType=keyof typeof requestNames;
export type Entry={
 request?:{type:'change';amount:number;impact:string}|{type:'form'|'selection';fields:string[]};
 response?:{values:string[];comment:string|null};
 submitted?:string;respondent?:string;
 id:string;kind:Kind;title:string;note:string|null;day:string|null;file:boolean;
 homeowner:boolean;state:'open'|'submitted'|'done';reply:string|null;created:string;
};
export type Project={id:string;title:string};
export type Person={id:string;name:string;email:string|null;phone:string|null;expires:string|null;last_seen:string|null;jobs:Project[]};
export type Template={id:string;title:string;spec:{type:'form'|'selection';fields:string[]}};
export type View={
 phasesOn?:boolean;teamOn?:boolean;target?:string;alerts?:boolean;emailReady?:boolean;hasEmail?:boolean;
 phases?:{id:string;photos:string[];title:string;state:string;start:string|null;end:string|null}[];
 trades?:{company:string;trade:string}[];templates?:Template[];estimates?:string[];
 catalogue?:{title:string;key:string;day:string;kind:string}[];
 stale?:boolean;visits?:string[];schedule?:boolean;failed?:boolean;automatic?:boolean;
 billing?:{due:number;remaining:number|null;modified:string;applied:number;
   rows:{number:string;day:string;dueDate?:string;total:number;due:number;history:{day:string;amount:number}[]}[]};
 job:string;title:string;entries:Entry[];jobs?:Project[];people?:Person[];
 summary:null|{headline:string;upcoming:string;remaining:number|null;due:number|null;modified:string};
};
export type Args=Record<string,string>;
export class HomeError extends Error {
 constructor(message:string,public status:number){super(message);}
}
export function client(token?:string){
 return async function call<T=unknown>(op:string,fields:Args={}):Promise<T>{
   const res=await fetch('/api/home-portal',{method:'POST',cache:'no-store',credentials:token?'omit':'same-origin',
     headers:{'Content-Type':'application/json','X-HP-Home':'1',...(token?{Authorization:'Bearer '+token}:{})},
     body:JSON.stringify({...fields,op})});
   const result=await res.json().catch(()=>null);
   if(!res.ok||!result)throw new HomeError(result?.error||'Portal unavailable. Please try again.',res.status);
   return result;
 };
}
export type Call=ReturnType<typeof client>;
export const accept='image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';
export async function share(call:Call,job:string,form:HTMLFormElement){
 const f=new FormData(form);
 const file=f.get('file');
 const title=String(f.get('title')||'').trim() || (file instanceof File?file.name:'');
 if(!title||title.length>160)throw Error('Enter a title of up to 160 characters.');
 const fields:Args={job,title,kind:String(f.get('kind')),note:String(f.get('note')||''),day:String(f.get('day')||'')};
 const category=fields.kind;
 const request=Object.hasOwnProperty.call(requestNames,category);
 if(request){
   fields.kind='task';
   fields.category=category;
   if(category==='change'){
     fields.amount=String(f.get('amount'));
     fields.impact=String(f.get('impact')||'').trim();
     if(!fields.note.trim()||!fields.impact)throw Error('Describe the work and schedule impact.');
   }else{
     const lines=String(f.get('fields')||'').split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
     if(lines.length<(category==='form'?1:2)||lines.length>8||lines.some(v=>v.length>120)||new Set(lines.map(v=>v.toLowerCase())).size!==lines.length)
       throw Error('Check the number and length of the lines and remove duplicates.');
     fields.fields=JSON.stringify(lines);
   }
 }
 if(file instanceof File&&file.size){
   if(file.size>20*1024*1024)throw Error('Choose a file under 20 MB.');
   const mime=file.type.toLowerCase();
   const slot=await call<{path:string;token:string}>('reserve',{job,mime});
   const {createClient}=await import('@supabase/supabase-js');
   const storage=createClient(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_ANON_KEY,{
     auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'hp-home-upload'}
   }).storage;
   const {error}=await storage.from('hp-home-private').uploadToSignedUrl(slot.path,slot.token,file,{contentType:mime});
   if(error)throw Error('Upload failed. Check the file and your connection.');
   fields.path=slot.path;
 }
 await call(request?'request':'post',fields);
}
export const dateLabel=(v:string)=>new Date(v.slice(0,10)+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
export const dollars=(v:number)=>v.toLocaleString('en-US',{style:'currency',currency:'USD'});
