-- Acceptance binds a carrier leg. Only a ringing event establishes a first ring.
-- Leave historical attempts unknown, as prior clients inferred ringing from HTTP.
alter table public.phone_outbound_attempts add column first_ring_at timestamptz;
grant select (screened_at,first_ring_at) on public.phone_outbound_attempts to authenticated;

create function public.record_callback_progress(
  p_id uuid,p_org uuid,p_employee uuid,p_digest text,p_leg text,p_status text,p_at timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_at is null or p_leg is null or p_status is null then return false; end if;
  if p_status in ('accepted','connecting') then
    update public.phone_outbound_attempts set state='accepted',leg_id=p_leg
      where id=p_id and organization_id=p_org and employee_id=p_employee and recipient_digest=p_digest
        and state in ('sending','uncertain','accepted') and (leg_id is null or leg_id=p_leg);
    return found;
  end if;
  if public.record_outbound_phone(p_id,p_org,p_employee,p_digest,'accepted',p_leg,p_status,p_at) is not true
    then return false; end if;
  if p_status='ringing' then
    update public.phone_outbound_attempts set first_ring_at=least(first_ring_at,p_at)
      where id=p_id and organization_id=p_org and leg_id=p_leg;
  end if;
  return true;
end;
$$;
revoke all on function public.record_callback_progress(uuid,uuid,uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.record_callback_progress(uuid,uuid,uuid,text,text,text,timestamptz) to service_role;

create function public.launch_readiness_progress() returns boolean language sql stable set search_path='' as $$
 select public.launch_readiness_callbacks()
   and exists(select 1 from pg_attribute where attrelid='public.phone_outbound_attempts'::regclass
    and not attisdropped and attname='first_ring_at')
   and has_function_privilege('service_role','public.record_callback_progress(uuid,uuid,uuid,text,text,text,timestamptz)','EXECUTE')
   and not has_function_privilege('authenticated','public.record_callback_progress(uuid,uuid,uuid,text,text,text,timestamptz)','EXECUTE');
$$;
revoke all on function public.launch_readiness_progress() from public,anon,authenticated;
grant execute on function public.launch_readiness_progress() to service_role;
