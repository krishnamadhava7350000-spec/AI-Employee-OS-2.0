-- Reserve one unit before generation. A started attempt consumes its reservation
-- even if the provider fails, since the provider may already have processed it.
create table public.public_chat_turns (
  session_id uuid not null references public.employee_sessions(id) on delete cascade,
  turn_id uuid not null,
  primary key (session_id, turn_id)
);
alter table public.public_chat_turns enable row level security;
revoke all on public.public_chat_turns from public, anon, authenticated;
grant select, insert on public.public_chat_turns to service_role;

create function public.reserve_chat_turn(
  p_session uuid, p_org uuid, p_employee uuid, p_turn uuid, p_limit integer
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  current_count integer;
begin
  select message_count into current_count from public.employee_sessions
    where id = p_session and organization_id = p_org and employee_id = p_employee
      and status = 'active' and expires_at > now()
    for update;
  if not found then return 'expired'; end if;
  if exists (select 1 from public.public_chat_turns where session_id = p_session and turn_id = p_turn)
    then return 'duplicate'; end if;
  if p_limit is null or current_count >= least(p_limit, 100000) then return 'limit'; end if;
  insert into public.public_chat_turns(session_id, turn_id) values (p_session, p_turn);
  update public.employee_sessions set message_count = message_count + 1, last_seen_at = now()
    where id = p_session;
  return 'reserved';
end;
$$;
revoke all on function public.reserve_chat_turn(uuid,uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.reserve_chat_turn(uuid,uuid,uuid,uuid,integer) to service_role;

-- A confirmation can finish the last allowed chat turn. Count it exactly
-- once when the single-use claim succeeds, without re-reading a stale count.
create function public.count_chat_confirmation() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.employee_sessions s
    set message_count = s.message_count + 1, last_seen_at = now()
    from public.conversations c
    where c.id = new.conversation_id and c.session_id = s.id
      and c.organization_id = new.organization_id and c.employee_id = new.employee_id;
  return new;
end;
$$;
revoke all on function public.count_chat_confirmation() from public, anon, authenticated;
create trigger count_chat_confirmation after update of confirmed_at on public.brain_actions
  for each row when (old.confirmed_at is null and new.confirmed_at is not null)
  execute function public.count_chat_confirmation();
