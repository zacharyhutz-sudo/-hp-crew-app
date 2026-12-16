const assert=require('node:assert/strict');
const es=require('esbuild');
(async()=>{
const js=await es.build({entryPoints:['netlify/functions/_homeBilling.ts'],platform:'node',bundle:true,write:false,plugins:[{name:'config',setup(b){b.onLoad({filter:/_qbo.ts$/},()=>({contents:"export const getQboConfig=()=>({apiBase:'https://example.invalid',env:'production'});export const getFreshAccessToken=async()=>({realmId:'99',accessToken:'test'})"}))}}]});
const target={};new Function('require','module',js.outputFiles[0].text)(require,target);
const {billing,summarize}=target.exports;
const config={customer:'42',job:'a',revision:null,contract:2500};
const admin={rpc:async(_,{action,args})=>{
 if(action==='save'){Object.assign(config,args,{saved:args.customer});}
 return {data:config};
}};
const row={Id:'1',TxnDate:'2026-12-04',TotalAmt:600.50,Balance:250.25,CustomerRef:{value:'42'},PrivateNote:'secret'};
const invoices=[row,{...row,Id:'2'}];
const payments=[{...row,TotalAmt:700.50,Line:['1','2'].map(TxnId=>({Amount:350.25,LinkedTxn:[{TxnType:'Invoice',TxnId}]}))}];
global.fetch=async url=>({ok:true,json:async()=>({QueryResponse:new URL(url).searchParams.get('query').includes('FROM Payment')?{Payment:payments}:{Invoice:invoices}})});
const list=await billing(admin,'billingList',{job:'a'});assert.equal(list.invoices.length,2);assert(!JSON.stringify(list).includes('secret'));
await billing(admin,'billingSave',{job:'a',customer:'42',realm:'production-99',ids:'1,1'});
assert.equal(config.snapshot.due,250.25);assert.equal(config.snapshot.remaining,2149.75);assert.equal(config.snapshot.rows[0].history.length,1);
assert(!JSON.stringify(config.snapshot).includes('secret'));
invoices.push({...row,Id:'3'});
row.Balance=0;await billing(admin,'scheduled',{});assert.equal(config.snapshot.due,0);assert.equal(config.hasNew,true);assert.equal(config.snapshot.rows.length,1);
row.CustomerRef.value='77';await assert.rejects(billing(admin,'scheduled',{}),/mapping/);
assert.throws(()=>summarize(invoices,payments,['4'],2500),/missing/);
console.log('PASS QuickBooks preview, payments, isolation, balances, scheduled updates');
})();
