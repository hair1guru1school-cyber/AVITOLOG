'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const base=path.resolve(__dirname,'../..');
const context={module:{exports:{}},Intl,Date,Number,Object,Array,Math};
vm.runInNewContext(fs.readFileSync(path.join(base,'js/work-journal.js'),'utf8'),context);
const j=context.module.exports;
const realm=(v)=>JSON.parse(JSON.stringify(v));
test('Moscow date boundary, leap-year calendar, month shift',()=>{
 assert.equal(j.dayKey('2026-12-31T21:01:00Z'),'2027-01-01');
 assert.equal(j.dayKey('2026-12-31T20:59:00Z'),'2026-12-31');
 assert.equal(j.shiftMonth('2027-01',-1),'2026-12');assert.equal(j.shiftMonth('2026-12',1),'2027-01');
 assert.equal(j.monthGrid('2028-02').filter(Boolean).length,29);
 assert.equal(j.monthGrid('2027-01').findIndex(Boolean),4); // Friday
});
test('AVITO-only filter uses event time and excludes Dot regardless of direction',()=>{
 const rows=[
  {id:'A',project:'dot',direction:'Контент',status:'done',completedAt:'2026-12-31T21:01:00Z',updatedAt:'2027-02-03T00:00:00Z'},
  {id:'B',project:'avitoboss',direction:'Контент',status:'in_progress',completedAt:null,updatedAt:'2027-01-03T00:00:00Z'},
  {id:'C',project:'dot',direction:'Код',status:'done',completedAt:'2027-01-04T00:00:00Z',updatedAt:'2027-01-04T00:00:00Z'}
 ];
 assert.deepEqual(realm(j.filterEntries(rows,'2027-01','Контент').map(r=>r.id)),['B']);
 assert.deepEqual(realm(j.filterEntries(rows,'2027-01','').map(r=>r.id)),['B']);
});
test('unknown time and corrections stay unknown; explicit zero counts as known',()=>{
 const t=realm(j.totals([{status:'done',correctionCount:null,elapsedMinutes:null,activeMinutes:null},{status:'done',correctionCount:0,elapsedMinutes:20,activeMinutes:8},{status:'in_progress',correctionCount:4,elapsedMinutes:100,activeMinutes:90}]));
 assert.deepEqual(t,{done:2,inProgress:1,corrections:{known:1,sum:0},elapsed:{known:1,sum:20},active:{known:1,sum:8}});
});
test('actual entry point loads journal hidden, guarded backend and no browser storage',()=>{
 const html=fs.readFileSync(path.join(base,'index.html'),'utf8');
 assert.match(html,/<button[^>]+aria-label="Дневник"[^>]+id="btnWorkJournal" hidden><svg[^>]+>[\s\S]*?<\/svg><\/button>/);
 assert.match(html,/js\/work-journal\.js\?v=20270102/);
 assert.match(html,/assets\/css\/work-journal\.css\?v=20270102/);
 const backend=fs.readFileSync(path.join(base,'js/backend-sync.js'),'utf8');
 assert.match(backend,/__avitologReadWorkJournal/);assert.match(backend,/rest\/v1\/work_journal_entries\?/);assert.match(backend,/project:'eq.avitoboss'/);assert.match(backend,/organization_id:'eq.'\+organization,owner_id:'eq.'\+owner/);
 const script=fs.readFileSync(path.join(base,'js/work-journal.js'),'utf8');
 assert.doesNotMatch(script,/localStorage|sessionStorage|innerHTML/);
});
test('migration statically checks owner policies, invoker, bounded batch and monotonic upsert',()=>{
 const sql=fs.readFileSync(path.join(base,'backend/supabase/migrations/20270102033000_work_journal_v1.sql'),'utf8');
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/);assert.match(sql,/FORCE ROW LEVEL SECURITY/);
 assert.match(sql,/ARRAY\['owner'\]/);assert.match(sql,/SECURITY INVOKER/);assert.doesNotMatch(sql,/SECURITY DEFINER/);
 assert.match(sql,/PRIMARY KEY \(organization_id,owner_id,source,source_id,project\)/);
 assert.match(sql,/WHERE excluded.updated_at>old.updated_at/);assert.match(sql,/total>500/);
 assert.match(sql,/Duplicate entry in batch/);assert.match(sql,/REVOKE ALL.*PUBLIC,anon,service_role/);
});

test('owner-only GET uses server project filter, MSK month boundaries and rejects mixed response',async()=>{
 const source=fs.readFileSync(path.join(base,'js/backend-sync.js'),'utf8');const start=source.indexOf('  window.__avitologReadWorkJournal =');const end=source.indexOf('  window.__avitologReadAgencyAds',start);let mixed=false,calls=[],uid='aa63f3cd-73bc-40c0-9b5f-ce62f3d28e49';
 const row={id:'fixture',source:'manual',source_id:'x',project:'avitoboss',direction:'Разработка',title:'test',status:'done',completed_at:'2027-01-01T12:00:00Z',updated_at:'2027-01-01T12:00:00Z',correction_count:null};
 const ctx={window:{AVITOLOG_KEY_SUFFIX:''},cfg:{url:'https://example.invalid',profileOrganizations:{fil:'org'}},serverOnlyMode:true,pendingWriteScope:()=> 'scope',backendIdentity:()=>({id:uid}),Date,Number,URLSearchParams,AbortSignal,authFetch:async(url,opts,scope)=>{calls.push({url,opts,scope});return {ok:true,json:async()=>[mixed?{...row,project:'dot'}:row]};}};
 vm.runInNewContext(source.slice(start,end),ctx);let out=await ctx.window.__avitologReadWorkJournal('2027-01');let q=new URL(calls[0].url).searchParams;assert.equal(q.get('project'),'eq.avitoboss');assert.equal(q.get('owner_id'),'eq.'+uid);assert.equal(q.get('organization_id'),'eq.org');assert.match(q.get('or'),/2027-01-01T00:00:00\+03:00/);assert.match(q.get('or'),/2027-02-01T00:00:00\+03:00/);assert.equal(calls[0].opts.method,'GET');assert.equal(out.entries[0].sourceId,'x');assert.equal(out.entries[0].correctionCount,null);
 mixed=true;await assert.rejects(()=>ctx.window.__avitologReadWorkJournal('2027-01'),/journal_invalid_response/);mixed=false;uid='manager';await assert.rejects(()=>ctx.window.__avitologReadWorkJournal('2027-01'),/journal_context_unavailable/);assert.equal(calls.length,2);
});
