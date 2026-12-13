-- Never run a side effect a second time to recover a lost phone response.
alter table public.phone_turn_cursors add column claimed_at timestamptz;
alter table public.phone_calls add column hangup_outcome text
  check (hangup_outcome in ('accepted','rejected','uncertain'));

-- A crashed process may leave a null reply. Resolve only on matching replay
-- or advancement to the next turn, while holding both the leg and cursor locks.
create or replace function public.begin_phone_turn(
  p_organization uuid, p_employee uuid, p_leg text, p_turn integer, p_digest text, p_greeting text, p_direction text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  leg public.phone_calls;
  cursor_row public.phone_turn_cursors;
begin
  select * into leg from public.phone_calls
  where organization_id=p_organization and employee_id=p_employee and carrier='exotel-leg'
    and carrier_call_id=p_leg and direction=p_direction and p_direction in ('inbound','outbound')
  for update;
  if not found or leg.status <> 'answered' or not exists (
    select 1 from public.ai_employees where id=p_employee and organization_id=p_organization and status='active'
  ) then return jsonb_build_object('kind','unavailable'); end if;

  if leg.conversation_id is null then
    if p_turn <> 0 then return jsonb_build_object('kind','conflict'); end if;
    insert into public.conversations (organization_id, employee_id, channel)
      values (p_organization,p_employee,'phone') returning id into leg.conversation_id;
    insert into public.messages (organization_id,conversation_id,role,content)
      values (p_organization,leg.conversation_id,'assistant',p_greeting);
    update public.phone_calls set conversation_id=leg.conversation_id where id=leg.id;
    insert into public.phone_turn_cursors (call_id, turn, text_digest, reply) values (leg.id,0,p_digest,p_greeting);
    return jsonb_build_object('kind','reply','text',p_greeting);
  end if;

  select * into strict cursor_row from public.phone_turn_cursors where call_id=leg.id for update;
  if cursor_row.reply is null and
      (cursor_row.claimed_at is null or cursor_row.claimed_at <= clock_timestamp() - interval '60 seconds')
      and ((p_turn=cursor_row.turn and p_digest=cursor_row.text_digest) or p_turn=cursor_row.turn+1) then
    cursor_row.reply := 'I could not verify the previous response. Please check with the team before repeating a request.';
    update public.phone_turn_cursors set reply=cursor_row.reply where call_id=leg.id;
  end if;
  if cursor_row.turn=p_turn and cursor_row.text_digest=p_digest and cursor_row.reply is not null then
    return jsonb_build_object('kind','reply','text',cursor_row.reply,'endCall',cursor_row.end_call);
  end if;
  if cursor_row.end_call or cursor_row.reply is null or p_turn <> cursor_row.turn+1 then
    return jsonb_build_object('kind','conflict');
  end if;
  update public.phone_turn_cursors set turn=p_turn,text_digest=p_digest,reply=null,claimed_at=clock_timestamp() where call_id=leg.id;
  return jsonb_build_object('kind','generate','conversationId',leg.conversation_id);
end;
$$;

-- A null result after a claim means the provider outcome remains unknown.
-- Only the first dispatch may write a terminal outcome. Reads never redial.
create function public.phone_hangup_outcome(p_org uuid,p_employee uuid,p_leg text,p_result text)
returns text language plpgsql security definer set search_path='' as $$
declare outcome text;
begin
  if p_result is not null then
    update public.phone_calls set hangup_outcome=p_result
      where organization_id=p_org and employee_id=p_employee and carrier='exotel-leg'
        and carrier_call_id=p_leg and direction='outbound' and hangup_requested
        and hangup_outcome is null;
  end if;
  select hangup_outcome into outcome from public.phone_calls
    where organization_id=p_org and employee_id=p_employee and carrier='exotel-leg'
      and carrier_call_id=p_leg and direction='outbound' and hangup_requested;
  return outcome;
end;
$$;
revoke all on function public.phone_hangup_outcome(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.phone_hangup_outcome(uuid,uuid,text,text) to service_role;

create function public.launch_readiness_20261213() returns boolean
language sql stable set search_path='' as $$
  select public.launch_readiness_20261212()
    and to_regprocedure('public.phone_hangup_outcome(uuid,uuid,text,text)') is not null
    and exists (select 1 from pg_catalog.pg_attribute
      where attrelid='public.phone_turn_cursors'::regclass and attname='claimed_at' and not attisdropped);
$$;
revoke all on function public.launch_readiness_20261213() from public,anon,authenticated;
grant execute on function public.launch_readiness_20261213() to service_role;
