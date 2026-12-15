import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source=fs.readFileSync(new URL('../../js/backend-sync.js',import.meta.url),'utf8');
const cashKey='avitolog_assets_my_v2', archive=cashKey+'_month_2026-12', current=cashKey+'_month_2027-01';
function setup(){
 let scope='owner_fil', ready=true, remote=[], writes=[], local=[], casError=false, hook=()=>{}, reads=0;
 const window={AVITOLOG_BACKEND_MODE:true,AVITOLOG_BACKEND_SERVER_ONLY:true,addEventListener(){},location:{search:''}};
 const index=source.lastIndexOf('})();');
 const code=source.slice(0,index)+`
  initialSyncReady=true; pendingWriteScope = testScope;
  isSashaOwnerEditing=()=>false; isServerOnlySashaViewer=()=>false;
  authFetch = testFetch; readRemote=testRemote;
  applyStorageValue=testApply;refreshOpenScreensAfterRemoteApply=()=>{};
  window.entry={writeKey,pendingWrites,writeInFlight,statePatchLocks,writeKeyKeepalive,prepareCashPush:pushCurrentProfileStateNow};
 `+source.slice(index);
 vm.runInNewContext(code,{window,document:{addEventListener(){}},URLSearchParams,
    testScope:()=>scope,
    Date:class extends Date { static now() { return Date.parse("2027-01-10T12:00:00Z"); } },
    testRemote:async()=>{reads++;return JSON.parse(JSON.stringify(remote));},
    testApply:(k,v)=>local.push([k,v]),
    testFetch:async(url,options)=>{if(url.endsWith('rollover_ready_v1')) return {ok:true,json:async()=>ready?'2027-01':null};
      hook(); const req=JSON.parse(options.body); writes.push([url,req]);
      return casError ? {ok:false,status:409} : {ok:true,json:async()=>req.p_edits.map(e=>({storage_key:e.key,revision:3}))};
    },
    localStorage:{getItem(){return null;},setItem(){}},console, setTimeout(){return 1;},clearTimeout(){}});
 return {window, writes,local,setScope(v){scope=v;},setRemote(v){remote=v;},enabled(v){ready=v;},fail(v){casError=v;},hook(f){hook=f;},reads:()=>reads};
}
const before='[{"paid":"20000"}]', after='[{"paid":"","expected":"20000"}]', later='[{"paid":"24000"}]';
const check=(key,revision)=>({key,revision}), edit=(key,value)=>({key,value});
const plan=()=>({checks:[check(cashKey,2),check(archive,8),check(current,0)],edits:[edit(cashKey,after),edit(current,after)]});

test('production backend entry makes one transaction; no writes until fence readiness',async()=>{
 const h=setup(); h.enabled(false);
 assert.equal(await h.window.__avitologCashRollover(()=>true,plan),false); assert.equal(h.reads(),0);
 h.enabled(true); h.setRemote([]);
 assert.equal(await h.window.__avitologCashRollover(()=>true,plan),true);
 assert.equal(h.writes.length,1); assert.match(h.writes[0][0],/avitolog_cash_cas_v1$/);
 assert.deepEqual(h.writes[0][1],{p_sasha:false,p_owner_edit:false,p_checks:plan().checks,p_edits:plan().edits,p_roll_month:'2027-01'});
 assert.deepEqual(h.local,[[cashKey,after],[current,after]]);
});
test('backend never queues an automatic stale write or overwrites edits typed before the response',async()=>{
 const h=setup();
 h.window.entry.pendingWrites[cashKey]={value:later};
 assert.equal(await h.window.__avitologCashRollover(()=>true,plan),false);
 assert.equal(h.writes.length,0);
 delete h.window.entry.pendingWrites[cashKey];
 h.fail(true);
 await assert.rejects(h.window.__avitologCashRollover(()=>true,plan),/изменилась/);
 assert.equal(h.local.length,0);
 h.fail(false);
 h.hook(()=>h.window.entry.pendingWrites[cashKey]={value:later});
 assert.equal(await h.window.__avitologCashRollover(()=>true,plan),true);
 assert.deepEqual(h.local,[[current,after]]);
 assert.equal(h.window.entry.pendingWrites[cashKey].value,later);
});
test('user cash edits pass one strict revision to CAS and reject stale/no-predecessor/keepalive paths',async()=>{
 const h=setup(); h.setRemote([{storage_key:cashKey,value_text:before,revision:2}]);
 const w=h.window.entry;
 assert.equal(w.writeKeyKeepalive(cashKey,after),false);
 await assert.rejects(w.writeKey(cashKey,later,'owner_fil',undefined),/исходная версия/);
 await assert.rejects(w.writeKey(cashKey,later,'owner_fil',after,Date.parse('2027-01-10T12:00:00Z')),/изменились/);
 assert.equal(h.writes.length,0);
 const ack=await w.writeKey(cashKey,later,'owner_fil',before,Date.parse('2027-01-10T12:00:00Z'));
 assert.equal(ack.revision,3);
 assert.deepEqual(h.writes[0][1],{p_sasha:false,p_owner_edit:false,p_checks:[check(cashKey,2),check(current,0)],p_edits:[edit(cashKey,later),edit(current,later)],p_roll_month:null});
});


test('server archive restore is versioned and forbids the current month and live key',async()=>{
 const h=setup();
 h.setRemote([{storage_key:archive,value_text:before,revision:8}]);
 h.window.__avitologBackendHistory=async()=>[{audit_id:10,value_text:after}];
 await assert.rejects(h.window.__avitologBackendRestoreHistory(cashKey,10),/закрытый архив/);
 await assert.rejects(h.window.__avitologBackendRestoreHistory(current,10),/закрытый архив/);
 h.fail(true);
 await assert.rejects(h.window.__avitologBackendRestoreHistory(archive,10),/изменилась/);
 assert.deepEqual(h.local,[]);
 h.fail(false);
 const r=await h.window.__avitologBackendRestoreHistory(archive,10);
 assert.equal(r.ok,true);
 assert.deepEqual(h.writes[1][1].p_checks,[check(archive,8)]);
 assert.deepEqual(h.local,[[archive,after]]);
});

test('manual save verifies queued/saved cash without using bulk restore as a writer',async()=>{
 const h=setup();
 h.setRemote([{storage_key:cashKey,value_text:before,revision:2}]);
 const r=await h.window.entry.prepareCashPush({verify:true,authoritativeRecords:[{key:cashKey,value:before}]});
 assert.equal(r.count,0); assert.equal(h.writes.length,0);
 await assert.rejects(h.window.entry.prepareCashPush({verify:true,authoritativeRecords:[{key:cashKey,value:after}]}),/отличается от сервера/);
 assert.equal(h.writes.length,0);
});

test('regular paired write is one RPC against both revisions; divergent snapshot and last-month drafts are not flushed',async()=>{
 const h=setup(); const w=h.window.entry; const stamp=Date.parse('2027-01-10T12:00:00Z');
 h.setRemote([{storage_key:cashKey,value_text:before,revision:2},{storage_key:current,value_text:later,revision:7}]);
 await assert.rejects(w.writeKey(cashKey,after,'owner_fil',before,stamp),/изменились/);
 await assert.rejects(w.writeKey(cashKey,after,'owner_fil',before,Date.parse('2026-12-25T12:00:00Z')),/другого месяца/);
 assert.deepEqual(h.writes,[]);
 h.setRemote([{storage_key:cashKey,value_text:before,revision:2},{storage_key:current,value_text:before,revision:8}]);
 h.fail(true);
 await assert.rejects(w.writeKey(cashKey,after,'owner_fil',before,stamp),/изменилась/);
 assert.deepEqual(h.local,[]);
 assert.deepEqual(h.writes[0][1].p_checks,[check(cashKey,2),check(current,8)]);
 h.fail(false);
 const legacy={scope:'owner_fil',value:after,previousValue:before,ts:stamp};
 w.pendingWrites[current]=legacy;
 await w.writeKey(cashKey,after,'owner_fil',before,stamp);
 assert.equal(w.pendingWrites[current],undefined);
 assert.deepEqual(h.local,[[current,after]]);
});
