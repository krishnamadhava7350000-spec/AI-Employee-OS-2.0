-- Commit the receipt and conversation entry in the same transaction as the
-- local evidence. A process can then stop before responding to the customer.
create function public.record_verified_brain_effect()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  action_row public.brain_actions;
  effect_key uuid;
  tool text;
  receipt_summary text;
  receipt_reference text;
  handoff_employee uuid;
  handoff_conversation uuid;
begin
  if tg_table_name = 'handoffs' then
    effect_key := new.idempotency_key;
    handoff_employee := new.employee_id;
    handoff_conversation := new.conversation_id;
    tool := 'request_human_handoff';
    receipt_summary := 'Your follow-up request is recorded for a teammate to review.';
    receipt_reference := left(new.id::text, 8);
  else
    effect_key := new.action_key;
    tool := 'book_calendar_slot';
    receipt_summary := format('Your appointment is booked from %s to %s (UTC).',
      to_char(new.starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI'),
      to_char(new.ends_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI'));
    receipt_reference := right(replace(effect_key::text, '-', ''), 8);
  end if;

  update public.brain_actions a
  set status = 'executed', lease_owner = null, lease_expires_at = null, error = null,
      execution_result = jsonb_build_object('verified', true, 'summary', receipt_summary,
        'reference', receipt_reference, 'timelineRecorded', true)
  where a.idempotency_key = effect_key and a.organization_id = new.organization_id
    and a.tool_name = tool and a.status = 'executing' and a.confirmed_at is not null
    and (tool <> 'request_human_handoff'
      or (a.employee_id = handoff_employee and a.conversation_id = handoff_conversation))
  returning a.* into action_row;
  -- Handoffs produced by other supported workflows have no Brain action.
  if not found then return new; end if;

  insert into public.messages (organization_id, conversation_id, role, content, metadata)
  values (action_row.organization_id, action_row.conversation_id, 'assistant',
    receipt_summary || ' Reference ' || receipt_reference || '.',
    jsonb_build_object('actionId', action_row.id, 'toolName', tool, 'verified', true, 'reference', receipt_reference));

  update public.conversations set last_message_at = now(),
      status = case when tool = 'request_human_handoff' and status = 'open'
        then 'handoff' else status end
  where id = action_row.conversation_id and organization_id = action_row.organization_id;

  return new;
end;
$$;

revoke all on function public.record_verified_brain_effect() from public, anon, authenticated, service_role;
create trigger handoffs_record_verified_effect after insert on public.handoffs
for each row execute function public.record_verified_brain_effect();
create trigger calendar_record_verified_effect after update of state on public.calendar_bookings
for each row when (old.state = 'held' and new.state = 'booked')
execute function public.record_verified_brain_effect();
