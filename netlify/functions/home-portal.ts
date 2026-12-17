import {emailReady,estimates} from './_project';
import type { Handler } from '@netlify/functions';
import { createHash, randomBytes } from 'node:crypto';
import { getAdminClient, requireApprover } from './_auth';

import { billing } from './_homeBilling';

const bucket='hp-home-private';
const types:Record<string,string>={
  'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic',
  'image/heif':'heif','application/pdf':'pdf'
};
const cookie='__Host-hp_home';
const secret=()=>randomBytes(32).toString('hex');
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const valid=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const respond=(statusCode:number,data:unknown,session?:string)=>({
  statusCode,headers:{
    'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
    ...(session===undefined?{}:{'Set-Cookie':cookie+'='+session+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+(session?2592000:0)})
  },body:JSON.stringify(data)
});
const reject=(status:number,error:string)=>respond(status,{error});

export const handler:Handler=async event=>{
  // Only same-origin JSON fetches. Never accept link tokens via GET.
  const headers=event.headers;
  if(event.httpMethod!=='POST'||headers['x-hp-home']!=='1'||!headers['content-type']?.startsWith('application/json')||
    (headers.origin && headers.origin!=='https://'+headers.host)||
    (headers['sec-fetch-site'] && headers['sec-fetch-site']!=='same-origin')) return reject(403,'Request denied.');
  if(!event.body||event.body.length>16000)return reject(400,'Invalid request.');
  try{
    const {op,...body}=JSON.parse(event.body);
    if(typeof op!=='string'||Object.entries(body).some(([key,v])=>typeof v!=='string'||v.length>(key==='answers'?12000:3000)))return reject(400,'Invalid input.');
    let staff:string|null=null;
    const admin=getAdminClient();
    let session=headers.cookie?.split(/;\s*/).find(v=>v.startsWith(cookie+'='))?.slice(cookie.length+1);
    let invite='';
    if(headers.authorization){
      try{staff=(await requireApprover(headers.authorization)).actorId;}
      catch{return reject(403,'Sign in as an approver to manage this portal.');}
      if(op==='estimateList'||op==='shareEstimate'){
        try{
          const list=await estimates(admin,body.job);
          if(op==='estimateList')return respond(200,{list});
          const match=list.find(i=>i.version===body.version&&i.key===body.key);
          if(!match)return reject(409,'This estimate changed. Refresh and review it again.');
          Object.assign(body,match);
        }catch{return reject(409,'Could not load estimates. Check the QuickBooks customer and connection.');}
      }
      if(['billingList','billingSave','billingRefresh','billingStop'].includes(op)){
        if(!body.job)return reject(400,'Choose a project.');
        try{return respond(200,await billing(admin,op,body));}
        catch(e){
          const messages:Record<string,string>={
            manual:'Unshare manually posted invoices before turning on QuickBooks.',
            duplicate:'An invoice is already shared on another project.',
            missing:'Select available invoices. Check for deleted or reassigned invoices.',
            mapping:'Check the QuickBooks customer and company. Stop sharing before changing accounts.',
            amount:'Check invoice amounts and USD currency before sharing.'
          };
          return reject(409,messages[e instanceof Error?e.message:'']||'QuickBooks unavailable. Check the connection and retry.');
        }
      }
      if(op==='invite'){
        invite=secret();
        body.invite=hash(invite);
      }
    }else if(op==='redeem'){
      if(!valid(body.invite))return reject(401,'This link is invalid.');
      session=secret();
      body.invite=hash(body.invite);
    }else if(!valid(session)){
      return reject(401,'Please request a new sign-in link.');
    }
    if(op==='alerts'&&body.enabled==='yes'&&!emailReady())return reject(409,'Email delivery is not configured.');
    if(op==='reserve'){
      if(!Object.hasOwnProperty.call(types,body.mime))return reject(400,'Choose a photo or PDF.');
      body.extension=types[body.mime];
    }
    if(op==='post' && body.kind==='trade' && (body.path || /@|https?:|www\./i.test(body.title+' '+body.note)))
      return reject(400,'Use only the company name and trade.');
    const {data,error}=await admin.rpc('hp_home_request',{
      op,p:body,staff,session_digest:staff?null:hash(session!)
    });
    if(error){
      if(error.message==='expired')return reject(401,'Link or session expired. Ask HP for a fresh link.');
      if(error.message==='denied')return reject(403,'This project is unavailable.');
      if(error.message==='email')return reject(400,'Ask HP to add an email address first.');
      if(error.code==='23505'&&['shareSource','shareEstimate'].includes(op))return reject(409,'Already shared. Refresh this project.');
      if(error.code==='23505')return reject(409,'Already on file. Choose the existing customer or check the contact details.');
      if(error.message==='trade')return reject(400,'Remove numbers from the contractor name and trade.');
      if(error.message==='file')return reject(400,'Upload a photo or PDF again.');
      if(error.message==='limit')return reject(429,'Upload limit reached. Try again later.');
      if(error.message==='duplicate_request')return reject(409,'An open request already has that title.');
      if(error.message==='invalid')return reject(400,'Check each required field and try again.');
      if(error.message==='changed')return reject(409,'This item has changed. Refresh to see the latest version.');
      return reject(400,'Could not save or retrieve the project. Please check your details and retry.');
    }
    if(op==='redeem')return respond(200,{},session);
    if(op==='logout')return respond(200,{},'');
    if(op==='invite')return respond(200,{invite});
    if(op==='reserve'){
      let {data:info}=await admin.storage.getBucket(bucket);
      if(!info){
        await admin.storage.createBucket(bucket,{public:false,fileSizeLimit:20971520,allowedMimeTypes:Object.keys(types)});
        info=(await admin.storage.getBucket(bucket)).data;
      }
      if(!info||info.public)return reject(503,'Private storage unavailable.');
      const {data:upload}=await admin.storage.from(bucket).createSignedUploadUrl(data.path,{upsert:false});
      if(!upload)return reject(503,'Could not start the upload.');
      return respond(200,{token:upload.token,path:upload.path});
    }
    if(op==='view')return respond(200,{...data,emailReady:emailReady()});
    if(op==='download'||op==='previewSource'){
      const {data:file}=await admin.storage.from(data.ops?'hp-ops-files':bucket).createSignedUrl(data.path,60);
      if(!file)return reject(404,'File unavailable.');
      return respond(200,{url:file.signedUrl});
    }
    return respond(200,data);
  }catch{return reject(500,'Unable to reach the customer portal. Please retry.');}
};
