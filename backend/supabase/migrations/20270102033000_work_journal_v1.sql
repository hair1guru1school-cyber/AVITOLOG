BEGIN;
CREATE TABLE public.work_journal_entries (
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  id text NOT NULL CHECK (length(id) BETWEEN 1 AND 240),
  source text NOT NULL CHECK (source IN ('dot_activity','avitoboss_activity','manual')),
  source_id text NOT NULL CHECK (length(source_id) BETWEEN 1 AND 240),
  project text NOT NULL CHECK (project IN ('dot','avitoboss')),
  direction text NOT NULL CHECK (length(btrim(direction)) BETWEEN 1 AND 120),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 240),
  result text NOT NULL CHECK (length(result) <= 2000),
  status text NOT NULL CHECK (status IN ('done','in_progress')),
  started_at timestamptz,
  completed_at timestamptz,
  correction_count integer CHECK (correction_count BETWEEN 0 AND 10000),
  elapsed_minutes integer CHECK (elapsed_minutes BETWEEN 0 AND 1000000),
  active_minutes integer CHECK (active_minutes BETWEEN 0 AND 1000000),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id,owner_id,source,source_id,project),
  CHECK ((status='done') = (completed_at IS NOT NULL)),
  CHECK (completed_at IS NULL OR completed_at <= updated_at),
  CHECK (started_at IS NULL OR started_at <= coalesce(completed_at, updated_at)),
  CHECK (elapsed_minutes IS NULL OR (started_at IS NOT NULL AND completed_at IS NOT NULL AND elapsed_minutes=floor(extract(epoch from (completed_at-started_at))/60)::integer)),
  CHECK (active_minutes IS NULL OR elapsed_minutes IS NULL OR active_minutes<=elapsed_minutes)
);
CREATE INDEX work_journal_month_idx ON public.work_journal_entries
(organization_id,owner_id,(coalesce(completed_at,updated_at)));
ALTER TABLE public.work_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_journal_entries FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_journal_entries FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.work_journal_entries TO authenticated;

-- The user requested a personal diary, not an organization-wide employee journal.
-- The existing AVITOLOG owner identity is also required to retain the current owner role.
CREATE FUNCTION public.work_journal_owner_v1() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT coalesce(auth.uid()='aa63f3cd-73bc-40c0-9b5f-ce62f3d28e49'::uuid AND
    public.has_org_role('2d775d05-277d-4955-82cd-f2abfaa25311'::uuid,ARRAY['owner']::public.organization_role[]),false)
$$;
REVOKE ALL ON FUNCTION public.work_journal_owner_v1() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.work_journal_owner_v1() TO authenticated;

CREATE POLICY work_journal_owner_select ON public.work_journal_entries FOR SELECT TO authenticated
USING (owner_id=(SELECT auth.uid()) AND organization_id='2d775d05-277d-4955-82cd-f2abfaa25311'::uuid AND (SELECT public.work_journal_owner_v1()));
CREATE POLICY work_journal_owner_insert ON public.work_journal_entries FOR INSERT TO authenticated
WITH CHECK (owner_id=(SELECT auth.uid()) AND organization_id='2d775d05-277d-4955-82cd-f2abfaa25311'::uuid AND (SELECT public.work_journal_owner_v1()));
CREATE POLICY work_journal_owner_update ON public.work_journal_entries FOR UPDATE TO authenticated
USING (owner_id=(SELECT auth.uid()) AND organization_id='2d775d05-277d-4955-82cd-f2abfaa25311'::uuid AND (SELECT public.work_journal_owner_v1()))
WITH CHECK (owner_id=(SELECT auth.uid()) AND organization_id='2d775d05-277d-4955-82cd-f2abfaa25311'::uuid AND (SELECT public.work_journal_owner_v1()));

CREATE FUNCTION public.read_work_journal_v1(p_month text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE from_date date; to_date date; entries jsonb;
BEGIN
  IF NOT public.work_journal_owner_v1() THEN RAISE EXCEPTION 'Journal access denied' USING ERRCODE='42501'; END IF;
  IF p_month IS NULL OR p_month !~ '^(20[0-9]{2})-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'Invalid month' USING ERRCODE='22023'; END IF;
  from_date := (p_month||'-01')::date;
  to_date := (from_date+interval '1 month')::date;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',e.id,'source',e.source,'sourceId',e.source_id,'project',e.project,'direction',e.direction,
    'title',e.title,'result',e.result,'status',e.status,'startedAt',e.started_at,'completedAt',e.completed_at,
    'correctionCount',e.correction_count,'elapsedMinutes',e.elapsed_minutes,'activeMinutes',e.active_minutes,'updatedAt',e.updated_at
  ) ORDER BY coalesce(e.completed_at,e.updated_at) DESC,e.source,e.source_id,e.project),'[]'::jsonb)
  INTO entries FROM public.work_journal_entries e
  WHERE e.organization_id='2d775d05-277d-4955-82cd-f2abfaa25311'::uuid AND e.owner_id=auth.uid()
    AND coalesce(e.completed_at,e.updated_at) >= (from_date::timestamp AT TIME ZONE 'Europe/Moscow')
    AND coalesce(e.completed_at,e.updated_at) < (to_date::timestamp AT TIME ZONE 'Europe/Moscow');
  RETURN jsonb_build_object('schema','work-journal/v1','month',p_month,'entries',entries);
END $$;

CREATE FUNCTION public.upsert_work_journal_v1(p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE row jsonb; total integer; changed integer;
BEGIN
  IF NOT public.work_journal_owner_v1() THEN RAISE EXCEPTION 'Journal access denied' USING ERRCODE='42501'; END IF;
  IF p_payload->>'schema' IS DISTINCT FROM 'work-journal/v1' OR jsonb_typeof(p_payload->'entries') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid journal payload' USING ERRCODE='22023'; END IF;
  total := jsonb_array_length(p_payload->'entries');
  IF total>500 THEN RAISE EXCEPTION 'Journal batch too large' USING ERRCODE='22023'; END IF;
  FOR row IN SELECT value FROM jsonb_array_elements(p_payload->'entries') LOOP
    IF jsonb_typeof(row) IS DISTINCT FROM 'object' OR NOT (row ?& ARRAY['id','source','sourceId','project','direction','title','result','status','startedAt','completedAt','correctionCount','elapsedMinutes','activeMinutes','updatedAt'])
      OR EXISTS (SELECT 1 FROM jsonb_object_keys(row) k WHERE k<>ALL(ARRAY['id','source','sourceId','project','direction','title','result','status','startedAt','completedAt','correctionCount','elapsedMinutes','activeMinutes','updatedAt']))
      OR EXISTS (SELECT 1 FROM unnest(ARRAY['id','source','sourceId','project','direction','title','result','status','updatedAt']) k WHERE jsonb_typeof(row->k) IS DISTINCT FROM 'string')
      OR EXISTS (SELECT 1 FROM unnest(ARRAY['startedAt','completedAt']) k WHERE jsonb_typeof(row->k) NOT IN ('string','null'))
      OR EXISTS (SELECT 1 FROM unnest(ARRAY['correctionCount','elapsedMinutes','activeMinutes']) k WHERE jsonb_typeof(row->k) NOT IN ('number','null') OR (jsonb_typeof(row->k)='number' AND row->>k !~ '^[0-9]+$'))
      OR EXISTS (SELECT 1 FROM unnest(ARRAY['startedAt','completedAt','updatedAt']) k WHERE jsonb_typeof(row->k)='string' AND (row->>k !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'))
    THEN RAISE EXCEPTION 'Invalid journal entry fields' USING ERRCODE='22023'; END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_payload->'entries') as v
    GROUP BY v->>'source',v->>'sourceId',v->>'project' HAVING count(*)>1)
  THEN RAISE EXCEPTION 'Duplicate entry in batch' USING ERRCODE='22023'; END IF;
  INSERT INTO public.work_journal_entries AS old
    (organization_id,owner_id,id,source,source_id,project,direction,title,result,status,started_at,completed_at,correction_count,elapsed_minutes,active_minutes,updated_at)
  SELECT '2d775d05-277d-4955-82cd-f2abfaa25311'::uuid,auth.uid(),v->>'id',v->>'source',v->>'sourceId',v->>'project',
    v->>'direction',v->>'title',v->>'result',v->>'status',(v->>'startedAt')::timestamptz,(v->>'completedAt')::timestamptz,
    (v->>'correctionCount')::integer,(v->>'elapsedMinutes')::integer,(v->>'activeMinutes')::integer,(v->>'updatedAt')::timestamptz
  FROM jsonb_array_elements(p_payload->'entries') as v
  ON CONFLICT (organization_id,owner_id,source,source_id,project)
  DO UPDATE SET id=excluded.id,direction=excluded.direction,title=excluded.title,result=excluded.result,
    status=excluded.status,started_at=excluded.started_at,completed_at=excluded.completed_at,
    correction_count=excluded.correction_count,elapsed_minutes=excluded.elapsed_minutes,active_minutes=excluded.active_minutes,updated_at=excluded.updated_at
  WHERE excluded.updated_at>old.updated_at;
  GET DIAGNOSTICS changed=ROW_COUNT;
  RETURN jsonb_build_object('schema','work-journal/v1','received',total,'changed',changed);
END $$;
REVOKE ALL ON FUNCTION public.read_work_journal_v1(text),public.upsert_work_journal_v1(jsonb) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.read_work_journal_v1(text),public.upsert_work_journal_v1(jsonb) TO authenticated;
COMMIT;
