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
test('filter uses event time and preserves status/project/direction',()=>{
 const rows=[
  {id:'A',project:'dot',direction:'Контент',status:'done',completedAt:'2026-12-31T21:01:00Z',updatedAt:'2027-02-03T00:00:00Z'},
  {id:'B',project:'avitoboss',direction:'Контент',status:'in_progress',completedAt:null,updatedAt:'2027-01-03T00:00:00Z'},
  {id:'C',project:'dot',direction:'Код',status:'done',completedAt:'2027-01-04T00:00:00Z',updatedAt:'2027-01-04T00:00:00Z'}
 ];
 assert.deepEqual(realm(j.filterEntries(rows,'2027-01','dot','Контент').map(r=>r.id)),['A']);
 assert.deepEqual(realm(j.filterEntries(rows,'2027-01','','').map(r=>r.id)),['C','B','A']);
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
 assert.match(backend,/__avitologReadWorkJournal/);assert.match(backend,/rest\/v1\/rpc\/read_work_journal_v1/);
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
