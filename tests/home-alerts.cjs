const assert=require('node:assert/strict');
const es=require('esbuild');
(async()=>{
const js=await es.build({entryPoints:['netlify/functions/_project.ts'],platform:'node',bundle:true,write:false,plugins:[{name:'config',setup(b){b.onLoad({filter:/_qbo.ts$/},()=>({contents:"export const getQboConfig=()=>({apiBase:'https://example.invalid',env:'production'});export const getFreshAccessToken=async()=>({realmId:'99',accessToken:'test'})"}))}}]});
const target={};new Function('require','module',js.outputFiles[0].text)(require,target);
const {deliver,estimates}=target.exports;
const row={Id:'1',CustomerRef:{value:'42',name:'Test'},TxnDate:'2026-12-01',TotalAmt:300.25,PrivateNote:'hidden',BillEmail:{Address:'hidden@example.invalid'}};
const admin={from:()=>({select:()=>({eq:()=>({single:async()=>({data:{qbo_customer_id:'42',qbo_estimate_id:'1'}})})})})};
global.fetch=async()=>({ok:true,json:async()=>({QueryResponse:{Estimate:[row]}})});
const list=await estimates(admin,'job');
assert.equal(list[0].linked,true);
assert.equal(list[0].note,'$300.25');
assert.doesNotMatch(JSON.stringify(list),/hidden/);
row.TotalAmt=510;
assert.notEqual(list[0].version,(await estimates(admin,'job'))[0].version);
row.CustomerRef.value='72';
await assert.rejects(estimates(admin,'job'),/mapping/);
const sent=[];
const acked=[];
admin.rpc=async(_,args)=>{
 if(args.ack){acked.push(args.ack);return {};}
 return {data:[{id:'one',recipient:'a@example.invalid',office:true},{id:'two',recipient:'b@example.invalid',office:false}]};
};
global.fetch=async(url,opts)=>{sent.push(opts);return {ok:sent.length===1}};
process.env.RESEND_API_KEY='';
await deliver(admin);assert.equal(sent.length,0);
Object.assign(process.env,{RESEND_API_KEY:'testing',HP_ALERT_FROM:'test@example.invalid',HP_PORTAL_ORIGIN:'https://portal.example.invalid'});
await deliver(admin);
assert.equal(sent.length,2);assert.deepEqual(acked,['one']);
assert.equal(sent[1].headers['Idempotency-Key'],'hp-two');
assert.match(sent[1].body,/portal.example.invalid\/home/);
assert.doesNotMatch(sent[1].body,/invite=|a@example/);
console.log('PASS QuickBooks estimate scope, changed estimate, alert opt-in, routing and retry');
})();
