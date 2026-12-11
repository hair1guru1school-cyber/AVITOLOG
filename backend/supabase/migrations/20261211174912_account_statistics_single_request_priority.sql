CREATE OR REPLACE FUNCTION public.avito_accounts_reserve_request(p_organization_id uuid, p_actor_id uuid, p_action text, p_account_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare bucket_name text; maximum integer; window_length interval; counter integer;
begin
  if not (exists(select 1 from public.organization_members where organization_id=p_organization_id and user_id=p_actor_id and role in ('owner','admin')) or (p_action in ('read','renew') and public.avito_messenger_actor_allowed(p_organization_id, p_actor_id))) then
    raise exception 'Permission denied' using errcode='42501';
  end if;
  if p_action='exchange' then bucket_name:='exchange'; maximum:=5; window_length:=interval '10 minutes';
  elsif p_action='read' then bucket_name:='read'; maximum:=60; window_length:=interval '1 minute';
  elsif p_action='renew' and p_account_id is not null then
    if not exists(select 1 from public.avito_personal_accounts where id=p_account_id and organization_id=p_organization_id and status='connected') then return false; end if;
    bucket_name:='renew:'||p_account_id::text; maximum:=5; window_length:=interval '10 minutes';
  elsif p_action='statistics' and p_account_id is not null then
    if not exists(select 1 from public.avito_personal_accounts where id=p_account_id and organization_id=p_organization_id and status='connected') then return false; end if;
    insert into public.avito_account_rate_limits(organization_id,bucket,window_started_at,request_count)
      values(p_organization_id,'statistics-priority:'||p_account_id::text,now(),1)
      on conflict(organization_id,bucket) do update set window_started_at=excluded.window_started_at,request_count=1;
    bucket_name:='metrics:'||p_account_id::text; maximum:=1; window_length:=interval '1 minute';
  elsif p_action='metrics' and p_account_id is not null then
    if not exists(select 1 from public.avito_personal_accounts where id=p_account_id and organization_id=p_organization_id and status='connected') then return false; end if;
    if exists(select 1 from public.avito_account_rate_limits where organization_id=p_organization_id and bucket='statistics-priority:'||p_account_id::text and window_started_at>now()-interval '70 seconds') then return false; end if;
    bucket_name:='metrics:'||p_account_id::text; maximum:=1; window_length:=interval '1 minute';
  else raise exception 'Invalid request' using errcode='22023'; end if;
  insert into public.avito_account_rate_limits(organization_id,bucket,window_started_at,request_count)
    values(p_organization_id,bucket_name,now(),1)
    on conflict(organization_id,bucket) do update set
      window_started_at=case when avito_account_rate_limits.window_started_at<=now()-window_length then now() else avito_account_rate_limits.window_started_at end,
      request_count=case when avito_account_rate_limits.window_started_at<=now()-window_length then 1 else least(avito_account_rate_limits.request_count+1,maximum+1) end
    returning request_count into counter;
  if p_action='statistics' and counter<=maximum then
    delete from public.avito_account_rate_limits where organization_id=p_organization_id and bucket='statistics-priority:'||p_account_id::text;
  end if;
  return counter<=maximum;
end $function$
;

CREATE OR REPLACE FUNCTION public.avito_invite_reserve_request(p_organization_id uuid, p_actor_id uuid, p_action text, p_connection_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (public.avito_invite_require_admin(p_organization_id, p_actor_id) or (p_action = 'read' and public.avito_messenger_actor_allowed(p_organization_id, p_actor_id))) then
    raise exception 'Avito permission denied' using errcode = '42501';
  end if;
  if p_action = 'read' then
    return public.avito_invite_bump_rate(p_organization_id, 'read:' || p_actor_id::text, 30, interval '1 minute');
  elsif p_action = 'statistics' and p_connection_id is not null then
    perform 1 from public.avito_connections where organization_id=p_organization_id and id=p_connection_id and status='connected' for share;
    if not found then return false;end if;
    insert into public.avito_invite_rate_limits(organization_id,bucket,window_started_at,request_count)
      values(p_organization_id,'statistics-priority:'||p_connection_id::text,now(),1)
      on conflict(organization_id,bucket) do update set window_started_at=excluded.window_started_at,request_count=1;
    if not public.avito_invite_bump_rate(p_organization_id,'metrics:'||p_connection_id::text,1,interval '1 minute') then return false;end if;
    delete from public.avito_invite_rate_limits where organization_id=p_organization_id and bucket='statistics-priority:'||p_connection_id::text;
    return true;
  elsif p_action = 'metrics' and p_connection_id is not null then
    if exists(select 1 from public.avito_invite_rate_limits where organization_id=p_organization_id and bucket='statistics-priority:'||p_connection_id::text and window_started_at>now()-interval '70 seconds') then return false;end if;
    perform 1 from public.avito_connections where organization_id = p_organization_id
      and id = p_connection_id and status = 'connected' for share;
    if not found then return false; end if;
    return public.avito_invite_bump_rate(p_organization_id, 'metrics:' || p_connection_id::text, 1, interval '1 minute');
  end if;
  raise exception 'Invalid request' using errcode = '22023';
end $function$
;
