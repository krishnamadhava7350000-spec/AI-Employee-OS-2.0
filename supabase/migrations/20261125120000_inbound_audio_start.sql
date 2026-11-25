alter table public.phone_calls add column audio_start_state text
  check (audio_start_state in ('starting','requested','rejected','unconfirmed'));

-- The carrier may repeat an answered notification. Reserve the only send before
-- contacting it, even if the response is subsequently lost.
create function public.transition_inbound_audio(p_org uuid, p_employee uuid, p_leg text, p_state text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_state not in ('starting','requested','rejected','unconfirmed') or p_state is null then
    raise exception 'Invalid audio dispatch state';
  end if;
  update public.phone_calls c set audio_start_state=p_state
    where organization_id=p_org and employee_id=p_employee and carrier='exotel-leg'
      and carrier_call_id=p_leg and direction='inbound'
      and ((p_state='starting' and audio_start_state is null and status='answered'
          and occurred_at between now()-interval '2 minutes' and now()+interval '30 seconds'
          and exists (select 1 from public.ai_employees e where e.id=p_employee
                        and e.organization_id=p_org and e.status='active'))
        or (p_state <> 'starting' and audio_start_state='starting'));
  return found;
end;
$$;
revoke all on function public.transition_inbound_audio(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.transition_inbound_audio(uuid,uuid,text,text) to service_role;
