-- Phase A only (additive). Enable the legacy fence separately after client verification.
CREATE OR REPLACE FUNCTION public.avitolog_cash_cas_v1(p_sasha boolean, p_owner_edit boolean, p_checks jsonb, p_edits jsonb, p_roll_month text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
DECLARE org uuid; r public.organization_role; joined timestamptz; k text; live_key text; business_month text; check_item jsonb; edit jsonb;
  curr bigint; expected bigint; stored text; out jsonb := '[]'; all_keys text[];
BEGIN
  IF auth.uid() IS NULL OR p_sasha IS NULL OR p_owner_edit IS NULL THEN
    RAISE EXCEPTION 'Cash scope required' USING ERRCODE='42501';
  END IF;
  IF p_roll_month IS NOT NULL THEN
    LOCK TABLE public.frontend_state_records IN ROW EXCLUSIVE MODE;
    -- Do not backfill December on release. First eligible boundary: 2027-01-01 05:00 Moscow.
    IF p_roll_month < '2027-01' OR p_roll_month IS DISTINCT FROM to_char(timezone('Europe/Moscow',statement_timestamp()) - interval '5 hours','YYYY-MM') THEN
      RAISE EXCEPTION 'Cash month changed; refresh' USING ERRCODE='PT409';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.frontend_state_records'::regclass
      AND tgname='avitolog_cash_fence_v1' AND tgenabled IN ('O','A')) THEN
      RAISE EXCEPTION 'Cash rollover is disabled' USING ERRCODE='PT409';
    END IF;
  END IF;
  SELECT om.organization_id,om.role,om.created_at INTO org,r,joined
    FROM public.organization_members om WHERE om.user_id=auth.uid() AND om.role IN ('manager','owner','admin')
    ORDER BY CASE WHEN p_sasha THEN CASE om.role WHEN 'manager' THEN 0 WHEN 'owner' THEN 1 ELSE 2 END
       ELSE CASE om.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END END, om.created_at LIMIT 1;
  -- Refuse a tie rather than risk choosing an organization different from read_frontend_state.
  IF (SELECT count(*) FROM public.organization_members WHERE user_id=auth.uid() AND role=r AND created_at IS NOT DISTINCT FROM joined)>1 THEN
    RAISE EXCEPTION 'Ambiguous cash organization' USING ERRCODE='42501';
  END IF;
  IF org IS NULL OR (r='manager' AND NOT p_sasha) THEN RAISE EXCEPTION 'Cash scope denied' USING ERRCODE='42501'; END IF;
  IF p_owner_edit AND (NOT p_sasha OR NOT public.has_org_role(org,ARRAY['owner','admin']::public.organization_role[]))
    THEN RAISE EXCEPTION 'Cash owner scope denied' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(p_checks) IS DISTINCT FROM 'array' OR jsonb_typeof(p_edits) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_checks) NOT BETWEEN 1 AND 8 OR jsonb_array_length(p_edits) NOT BETWEEN 1 AND 8
    OR octet_length(p_edits::text) > 12000000 THEN RAISE EXCEPTION 'Invalid cash edits'; END IF;
  IF (SELECT count(DISTINCT j->>'key') FROM jsonb_array_elements(p_checks) j) <> jsonb_array_length(p_checks)
    OR (SELECT count(DISTINCT j->>'key') FROM jsonb_array_elements(p_edits) j) <> jsonb_array_length(p_edits) THEN
    RAISE EXCEPTION 'Duplicate cash keys';
  END IF;
  business_month:=to_char(timezone('Europe/Moscow',statement_timestamp()) - interval '5 hours','YYYY-MM');
  -- A live cash write is never committed without the identical same-month
  -- snapshot, regardless of client/version. Closed archives are independent.
  FOR edit IN SELECT j FROM jsonb_array_elements(p_edits) j LOOP
    k:=edit->>'key';
    IF k ~ '^avitolog_assets_(my|sasha)_v2(_sasha)?$' THEN
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_edits) j
        WHERE j->>'key'=k||'_month_'||business_month AND j->>'value'=edit->>'value') THEN
        RAISE EXCEPTION 'Live cash requires the matching business-month snapshot' USING ERRCODE='PT409';
      END IF;
    ELSIF k ~ '^avitolog_assets_(my|sasha)_v2(_sasha)?_month_[0-9]{4}-[0-9]{2}$' THEN
      live_key:=regexp_replace(k,'_month_[0-9]{4}-[0-9]{2}$','');
      IF right(k,7)>business_month OR right(k,7)=business_month AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_edits) j WHERE j->>'key'=live_key AND j->>'value'=edit->>'value'
      ) THEN RAISE EXCEPTION 'Open cash snapshot requires the matching live ledger' USING ERRCODE='PT409'; END IF;
    END IF;
  END LOOP;
  all_keys:=ARRAY(SELECT j->>'key' FROM jsonb_array_elements(p_checks) j ORDER BY j->>'key');
  FOR check_item IN SELECT j FROM jsonb_array_elements(p_checks) j ORDER BY j->>'key' LOOP
    k:=check_item->>'key';
    IF k !~ '^avitolog_assets_(my|sasha|base)_v2(_sasha)?(_month_[0-9]{4}-(0[1-9]|1[0-2]))?$'
      OR (k ~ '_v2_sasha($|_)') <> p_sasha
      OR coalesce(check_item->>'revision','') !~ '^(0|[1-9][0-9]{0,17})$' THEN RAISE EXCEPTION 'Invalid cash check'; END IF;
    -- Covers absent rows; overlapping CAS batches lock keys in the same order.
    PERFORM pg_advisory_xact_lock(hashtextextended('avitolog:cash:v1:'||org::text||':'||k,0));
    expected:=(check_item->>'revision')::bigint;
    SELECT revision INTO curr FROM public.frontend_state_records WHERE organization_id=org AND storage_key=k FOR UPDATE;
    IF coalesce(curr,0) <> expected THEN RAISE EXCEPTION 'Cash conflict; refresh and retry' USING ERRCODE='PT409'; END IF;
  END LOOP;
  PERFORM set_config('avitolog.cash_cas_org',org::text,true);
  FOR edit IN SELECT j FROM jsonb_array_elements(p_edits) j ORDER BY j->>'key' LOOP
    k:=edit->>'key';
    IF NOT k=ANY(all_keys) OR jsonb_typeof(edit->'value') IS DISTINCT FROM 'string' OR jsonb_typeof((edit->>'value')::jsonb) IS DISTINCT FROM 'array'
      THEN RAISE EXCEPTION 'Invalid cash value'; END IF;
    SELECT value_text INTO stored FROM public.frontend_state_records WHERE organization_id=org AND storage_key=k;
    -- Do not audit a retry when both the predecessor and proposed value already match.
    IF stored IS DISTINCT FROM edit->>'value' AND p_owner_edit THEN
      -- Reuse the existing production owner authorization and Sasha writer trigger.
      -- This helper chooses organization with the same per-profile selection.
      curr:=(public.upsert_sasha_owner_state(k,edit->>'value')->>'revision')::bigint;
    ELSIF stored IS DISTINCT FROM edit->>'value' THEN
      INSERT INTO public.frontend_state_records(organization_id,storage_key,value_text,updated_by)
        VALUES(org,k,edit->>'value',auth.uid())
      ON CONFLICT (organization_id,storage_key) DO UPDATE
      SET value_text=excluded.value_text, revision=frontend_state_records.revision+1, updated_by=auth.uid()
      RETURNING revision INTO curr;
    ELSE
      SELECT revision INTO curr FROM public.frontend_state_records WHERE organization_id=org AND storage_key=k;
    END IF;
    out:=out||jsonb_build_array(jsonb_build_object('storage_key',k,'revision',curr));
  END LOOP;
  PERFORM set_config('avitolog.cash_cas_org','',true);
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION public.avitolog_cash_cas_v1(boolean,boolean,jsonb,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.avitolog_cash_cas_v1(boolean,boolean,jsonb,jsonb,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.avitolog_cash_rollover_ready_v1()
RETURNS text LANGUAGE sql SECURITY INVOKER SET search_path TO '' AS $$
  SELECT CASE WHEN auth.uid() IS NOT NULL
  AND to_char(timezone('Europe/Moscow',statement_timestamp()) - interval '5 hours','YYYY-MM') >= '2027-01'
  AND EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid='public.frontend_state_records'::regclass
       AND tgname='avitolog_cash_fence_v1' AND tgenabled IN ('O','A')
  ) THEN to_char(timezone('Europe/Moscow',statement_timestamp()) - interval '5 hours','YYYY-MM') ELSE NULL END
$$;
REVOKE ALL ON FUNCTION public.avitolog_cash_rollover_ready_v1() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.avitolog_cash_rollover_ready_v1() TO authenticated;
