-- A carrier can report that a leg ended without reporting its disposition.
alter table public.phone_calls drop constraint phone_calls_status_check;
alter table public.phone_calls add constraint phone_calls_status_check
  check (status in ('ringing','answered','completed','busy','failed','no_answer','ended'));

create or replace function public.record_phone_call_event(
  p_organization_id uuid, p_employee_id uuid, p_carrier text, p_carrier_call_id text,
  p_direction text, p_status text, p_occurred_at timestamptz, p_duration_seconds integer
) returns void language sql security definer set search_path = '' as $$
  insert into public.phone_calls as saved
    (organization_id, employee_id, carrier, carrier_call_id, direction, status, occurred_at, duration_seconds)
  values (p_organization_id, p_employee_id, p_carrier, p_carrier_call_id, p_direction, p_status, p_occurred_at, p_duration_seconds)
  on conflict (organization_id, carrier, carrier_call_id) do update
    set status = excluded.status, occurred_at = excluded.occurred_at,
        duration_seconds = coalesce(excluded.duration_seconds, saved.duration_seconds)
    where saved.employee_id = excluded.employee_id and saved.direction = excluded.direction
      and excluded.occurred_at >= saved.occurred_at
      and (saved.status = excluded.status or saved.status = 'ringing'
        or (saved.status = 'ended' and excluded.status in ('completed','failed','busy','no_answer'))
        or (saved.status = 'answered' and excluded.status in ('completed','failed','ended')));
$$;
