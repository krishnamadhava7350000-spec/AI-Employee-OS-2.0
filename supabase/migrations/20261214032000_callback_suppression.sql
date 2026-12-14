-- One last check after reservation, immediately before the external request.
-- Do not store the supplied lookup digest or raw phone in the attempts table.
alter table public.phone_outbound_attempts
 add column screened_at timestamptz,
 add column suppressed_at timestamptz;
grant select (suppressed_at) on public.phone_outbound_attempts to authenticated;

create function public.screen_requested_callback(p_id uuid,p_org uuid,p_employee uuid,p_actor uuid,p_digest text,p_lookup text)
returns text language plpgsql security definer set search_path='' as $$
begin
 if (p_lookup ~ '^[a-f0-9]{64}$') is not true then return 'unavailable'; end if;
 perform 1 from public.phone_outbound_attempts
 where id=p_id and organization_id=p_org and employee_id=p_employee and approved_by=p_actor
 and recipient_digest=p_digest and state='sending' and screened_at is null for update;
 if not found then return 'unavailable'; end if;
 if not exists(select 1 from public.memberships where organization_id=p_org and user_id=p_actor and role in ('owner','admin'))
 or not exists(select 1 from public.ai_employees where organization_id=p_org and id=p_employee and status='active')
 then
  update public.phone_outbound_attempts set state='rejected',screened_at=clock_timestamp() where id=p_id;
  return 'unavailable';
 end if;
 if exists(select 1 from public.campaign_leads l where l.organization_id=p_org and l.opted_out_at is not null
    and encode(sha256(convert_to(p_org::text||'/'||l.phone,'UTF8')),'hex')=p_lookup)
 then
  update public.phone_outbound_attempts set state='rejected',screened_at=now(),suppressed_at=now() where id=p_id;
  return 'suppressed';
 end if;
 update public.phone_outbound_attempts set screened_at=clock_timestamp() where id=p_id;
 return 'permitted';
end;
$$;
revoke all on function public.screen_requested_callback(uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.screen_requested_callback(uuid,uuid,uuid,uuid,text,text) to service_role;

create function public.launch_readiness_callbacks() returns boolean language sql stable set search_path='' as $$
 select public.launch_readiness_sources()
   and (select count(*)=2 from pg_attribute where attrelid='public.phone_outbound_attempts'::regclass
    and not attisdropped and attname in ('screened_at','suppressed_at'))
   and has_function_privilege('service_role','public.screen_requested_callback(uuid,uuid,uuid,uuid,text,text)','EXECUTE')
   and not has_function_privilege('authenticated','public.screen_requested_callback(uuid,uuid,uuid,uuid,text,text)','EXECUTE');
$$;
revoke all on function public.launch_readiness_callbacks() from public,anon,authenticated;
grant execute on function public.launch_readiness_callbacks() to service_role;
