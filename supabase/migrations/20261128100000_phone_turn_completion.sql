-- Store a caller-requested closing on both legs. Only the existing outbound
-- hangup RPC can claim a carrier-side hangup.
create or replace function public.finish_phone_turn(
  p_conversation uuid, p_turn integer, p_reply text, p_end boolean
) returns boolean language sql security definer set search_path = '' as $$
  with finished as (
    update public.phone_turn_cursors c
    set reply = p_reply, end_call = p_end
    from public.phone_calls p
    where p.conversation_id = p_conversation and c.call_id = p.id
      and p.status = 'answered' and c.turn = p_turn and c.reply is null
    returning 1
  )
  select exists (select 1 from finished);
$$;
