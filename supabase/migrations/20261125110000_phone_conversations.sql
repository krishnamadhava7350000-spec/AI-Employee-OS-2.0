alter type public.conversation_channel add value 'phone';
alter table public.conversations drop constraint conversations_channel_session;
alter table public.conversations add constraint conversations_channel_session check (
  (channel = 'web' and session_id is not null)
  or (channel::text in ('internal','phone') and session_id is null)
);

alter table public.phone_calls
  add column conversation_id uuid unique,
  add constraint phone_calls_conversation_fk foreign key (conversation_id, employee_id, organization_id)
    references public.conversations (id, employee_id, organization_id);

-- Only the speech bridge needs the replay cursor. Customer audio is never stored.
create table public.phone_turn_cursors (
  call_id uuid primary key references public.phone_calls(id) on delete cascade,
  turn integer not null,
  text_digest text not null,
  reply text
);
alter table public.phone_turn_cursors enable row level security;
revoke all on public.phone_turn_cursors from public, authenticated, anon;

create function public.begin_inbound_phone_turn(
  p_organization uuid, p_employee uuid, p_leg text, p_turn integer, p_digest text, p_greeting text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  leg public.phone_calls;
  cursor_row public.phone_turn_cursors;
begin
  select * into leg from public.phone_calls
  where organization_id=p_organization and employee_id=p_employee and carrier='exotel-leg'
    and carrier_call_id=p_leg and direction='inbound'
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
    insert into public.phone_turn_cursors values (leg.id,0,p_digest,p_greeting);
    return jsonb_build_object('kind','reply','text',p_greeting);
  end if;

  select * into strict cursor_row from public.phone_turn_cursors where call_id=leg.id;
  if cursor_row.turn=p_turn and cursor_row.text_digest=p_digest and cursor_row.reply is not null then
    return jsonb_build_object('kind','reply','text',cursor_row.reply);
  end if;
  if cursor_row.reply is null or p_turn <> cursor_row.turn+1 then
    return jsonb_build_object('kind','conflict');
  end if;
  update public.phone_turn_cursors set turn=p_turn,text_digest=p_digest,reply=null where call_id=leg.id;
  return jsonb_build_object('kind','generate','conversationId',leg.conversation_id);
end;
$$;

create function public.finish_inbound_phone_turn(p_conversation uuid,p_turn integer,p_reply text)
returns boolean language sql security definer set search_path = '' as $$
  with finished as (
    update public.phone_turn_cursors c set reply=p_reply from public.phone_calls p
      where p.conversation_id=p_conversation and c.call_id=p.id and c.turn=p_turn and c.reply is null
      returning p.status
  ) select exists(select 1 from finished where status='answered');
$$;

revoke all on function public.begin_inbound_phone_turn(uuid,uuid,text,integer,text,text),
  public.finish_inbound_phone_turn(uuid,integer,text) from public, anon, authenticated;
grant execute on function public.begin_inbound_phone_turn(uuid,uuid,text,integer,text,text),
  public.finish_inbound_phone_turn(uuid,integer,text) to service_role;

create function public.close_phone_conversation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations set status='closed'
    where id=new.conversation_id and organization_id=new.organization_id and channel::text='phone';
  return new;
end;
$$;
revoke all on function public.close_phone_conversation() from public, authenticated, anon;
create trigger close_phone_conversation after update of status on public.phone_calls
  for each row when (new.conversation_id is not null and old.status='answered' and new.status <> 'answered')
  execute function public.close_phone_conversation();
