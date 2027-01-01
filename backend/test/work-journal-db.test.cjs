'use strict';
// Non-production SQL smoke test; run with locally installed @electric-sql/pglite (see docs).
const {PGlite}=require(process.env.PGLITE_PATH||'@electric-sql/pglite');
const fs=require('node:fs'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
const migration=fs.readFileSync(path.resolve(__dirname,'../supabase/migrations/20270102033000_work_journal_v1.sql'),'utf8');
const owner='aa63f3cd-73bc-40c0-9b5f-ce62f3d28e49',org='2d775d05-277d-4955-82cd-f2abfaa25311',manager='00000000-0000-4000-8000-000000000002';
const row={id:'test',source:'dot_activity',sourceId:'test-v1',project:'dot',direction:'Demo',title:'Test',result:'Synthetic example',status:'done',startedAt:null,completedAt:'2026-12-31T21:01:00Z',correctionCount:null,elapsedMinutes:null,activeMinutes:null,updatedAt:'2026-12-31T21:01:00Z'};
test('execute actual migration, owner-only access, replay, validation and Moscow boundary',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  GRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role;
  CREATE TABLE public.organizations(id uuid PRIMARY KEY);
  CREATE TYPE public.organization_role AS ENUM('owner','manager');
  CREATE TABLE public.organization_members(organization_id uuid,user_id uuid,role public.organization_role);
  INSERT INTO auth.users VALUES ('${owner}'),('${manager}'); INSERT INTO public.organizations VALUES ('${org}');
  INSERT INTO public.organization_members VALUES ('${org}','${owner}','owner'),('${org}','${manager}','manager');
  CREATE FUNCTION public.has_org_role(target_org uuid,allowed public.organization_role[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.organization_members WHERE organization_id=target_org AND user_id=auth.uid() AND role=ANY(allowed))$$;`);
  await db.exec(migration);
  async function identity(uid,role='authenticated'){await db.exec('RESET ROLE; SET ROLE '+role);await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);}
  async function upsert(e){return (await db.query('select public.upsert_work_journal_v1($1::jsonb) as out',[JSON.stringify({schema:'work-journal/v1',entries:Array.isArray(e)?e:[e]})])).rows[0].out;}
  async function read(month){return (await db.query('select public.read_work_journal_v1($1) as out',[month])).rows[0].out;}
  await identity(owner);
  assert.deepEqual(await upsert(row),{schema:'work-journal/v1',received:1,changed:1});
  assert.equal((await upsert(row)).changed,0);
  assert.equal((await upsert({...row,result:'old',updatedAt:'2026-12-31T20:01:00Z',completedAt:'2026-12-31T20:01:00Z'})).changed,0);
  assert.equal((await upsert({...row,result:'new',updatedAt:'2027-01-02T00:00:00Z'})).changed,1);
  assert.equal((await read('2027-01')).entries[0].result,'new');
  assert.equal((await read('2027-01')).entries[0].elapsedMinutes,null);
  assert.equal((await read('2026-12')).entries.length,0);
  await assert.rejects(()=>upsert([row,row]),/Duplicate entry/);
  await assert.rejects(()=>upsert({...row,sourceId:'invalid',elapsedMinutes:15}),/violates check constraint/);
  await assert.rejects(()=>upsert({...row,sourceId:'decimal',correctionCount:1.7}),/Invalid journal/);
  await assert.rejects(()=>upsert({...row,sourceId:'extraneous',owner_id:manager}),/Invalid journal/);
  await assert.rejects(()=>read('invalid'),/Invalid month/);
  await identity(manager);
  assert.equal((await db.query('select count(*)::int AS count from public.work_journal_entries')).rows[0].count,0);
  await assert.rejects(()=>read('2027-01'),/Journal access denied/);
  await assert.rejects(()=>upsert(row),/Journal access denied/);
  await identity('','anon'); await assert.rejects(()=>read('2027-01'),/permission denied/);
  await assert.rejects(()=>db.query('select * from public.work_journal_entries'),/permission denied/);
  await identity('','service_role'); await assert.rejects(()=>read('2027-01'),/permission denied/);
  await db.exec('RESET ROLE; UPDATE public.organization_members SET role=\'manager\' WHERE user_id=\''+owner+'\';');
  await identity(owner); await assert.rejects(()=>read('2027-01'),/Journal access denied/);
 } finally {await db.close();}
});
