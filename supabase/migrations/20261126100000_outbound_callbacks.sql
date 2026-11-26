create table public.phone_outbound_attempts (
  id uuid primary key,
  organization_id uuid not null,
  employee_id uuid not null,
  approved_by uuid not null,
  recipient_digest text not null check (length(recipient_digest)=64),
  state text not null default 'sending' check (state in ('sending','accepted','rejected','uncertain')),
  leg_id text,
  created_at timestamptz not null default now(),
  constraint phone_attempt_employee_fk foreign key (employee_id, organization_id)
    references public.ai_employees(id, organization_id),
  unique (organization_id,leg_id)
);
alter table public.phone_outbound_attempts enable row level security;
revoke all on public.phone_outbound_attempts from public, anon, authenticated, service_role;
grant select (id,organization_id,state,created_at) on public.phone_outbound_attempts to authenticated;
create policy phone_outbound_attempt_read on public.phone_outbound_attempts
  for select to authenticated using (public.is_org_member(organization_id));

create function public.reserve_outbound_phone(p_id uuid,p_org uuid,p_employee uuid,p_actor uuid,p_digest text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  insert into public.phone_outbound_attempts (id,organization_id,employee_id,approved_by,recipient_digest)
    select p_id,p_org,p_employee,p_actor,p_digest
    where exists (select 1 from public.ai_employees where id=p_employee and organization_id=p_org and status='active')
      and exists (select 1 from public.memberships where organization_id=p_org and user_id=p_actor and role in ('owner','admin'))
    on conflict (id) do nothing;
  return found;
end;
$$;

-- Carrier events may arrive before the dial response. Both can establish the
-- same binding, and a later transport failure cannot demote an accepted leg.
create function public.record_outbound_phone(
  p_id uuid,p_org uuid,p_employee uuid,p_digest text,p_state text,
  p_leg text default null,p_status text default null,p_at timestamptz default null
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_state='accepted' and p_leg is not null and p_at is not null and p_status is not null then
    update public.phone_outbound_attempts set state='accepted',leg_id=p_leg
      where id=p_id and organization_id=p_org and employee_id=p_employee and recipient_digest=p_digest
        and state in ('sending','uncertain','accepted') and (leg_id is null or leg_id=p_leg);
    if not found then return false; end if;
    perform public.record_phone_call_event(p_org,p_employee,'exotel-leg',p_leg,'outbound',p_status,p_at,null);
    if not exists (
      select 1 from public.phone_calls where organization_id=p_org and employee_id=p_employee
        and carrier='exotel-leg' and carrier_call_id=p_leg and direction='outbound'
    ) then raise exception 'Call leg binding mismatch'; end if;
    return true;
  end if;
  if p_state not in ('rejected','uncertain') then return false; end if;
  update public.phone_outbound_attempts set state=p_state
    where id=p_id and organization_id=p_org and employee_id=p_employee and recipient_digest=p_digest and state='sending';
  return found;
end;
$$;

alter table public.phone_turn_cursors add column end_call boolean not null default false;
alter table public.phone_calls add column hangup_requested boolean not null default false;

create function public.begin_phone_turn(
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

  select * into strict cursor_row from public.phone_turn_cursors where call_id=leg.id;
  if cursor_row.turn=p_turn and cursor_row.text_digest=p_digest and cursor_row.reply is not null then
    return jsonb_build_object('kind','reply','text',cursor_row.reply,'endCall',cursor_row.end_call);
  end if;
  if cursor_row.end_call or cursor_row.reply is null or p_turn <> cursor_row.turn+1 then
    return jsonb_build_object('kind','conflict');
  end if;
  update public.phone_turn_cursors set turn=p_turn,text_digest=p_digest,reply=null where call_id=leg.id;
  return jsonb_build_object('kind','generate','conversationId',leg.conversation_id);
end;
$$;

create function public.finish_phone_turn(p_conversation uuid,p_turn integer,p_reply text,p_end boolean)
returns boolean language sql security definer set search_path='' as $$
  with finished as (
    update public.phone_turn_cursors c set reply=p_reply,end_call=p_end from public.phone_calls p
      where p.conversation_id=p_conversation and c.call_id=p.id and c.turn=p_turn and c.reply is null
        and (not p_end or p.direction='outbound')
      returning p.status
  ) select exists(select 1 from finished where status='answered');
$$;

create function public.claim_phone_hangup(p_org uuid,p_employee uuid,p_leg text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update public.phone_calls p set hangup_requested=true
    where p.organization_id=p_org and p.employee_id=p_employee and p.carrier='exotel-leg'
      and p.carrier_call_id=p_leg and p.direction='outbound' and p.status='answered'
      and not p.hangup_requested and exists (select 1 from public.phone_turn_cursors c
                                            where c.call_id=p.id and c.end_call);
  return found;
end;
$$;

revoke all on function public.reserve_outbound_phone(uuid,uuid,uuid,uuid,text),
  public.record_outbound_phone(uuid,uuid,uuid,text,text,text,text,timestamptz),
  public.begin_phone_turn(uuid,uuid,text,integer,text,text,text),
  public.finish_phone_turn(uuid,integer,text,boolean),public.claim_phone_hangup(uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.reserve_outbound_phone(uuid,uuid,uuid,uuid,text),
  public.record_outbound_phone(uuid,uuid,uuid,text,text,text,text,timestamptz),
  public.begin_phone_turn(uuid,uuid,text,integer,text,text,text),
  public.finish_phone_turn(uuid,integer,text,boolean),public.claim_phone_hangup(uuid,uuid,text)
  to service_role;

create function public.transition_phone_audio(p_org uuid, p_employee uuid, p_leg text, p_state text, p_direction text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_state not in ('starting','requested','rejected','unconfirmed') or p_state is null then
    raise exception 'Invalid audio dispatch state';
  end if;
  update public.phone_calls c set audio_start_state=p_state
    where organization_id=p_org and employee_id=p_employee and carrier='exotel-leg'
      and carrier_call_id=p_leg and direction=p_direction and p_direction in ('inbound','outbound')
      and ((p_state='starting' and audio_start_state is null and status='answered'
          and occurred_at between now()-interval '2 minutes' and now()+interval '30 seconds'
          and exists (select 1 from public.ai_employees e where e.id=p_employee
                        and e.organization_id=p_org and e.status='active'))
        or (p_state <> 'starting' and audio_start_state='starting'));
  return found;
end;
$$;
revoke all on function public.transition_phone_audio(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.transition_phone_audio(uuid,uuid,text,text,text) to service_role;
