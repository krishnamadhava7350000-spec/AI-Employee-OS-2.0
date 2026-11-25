-- Persist carrier call summaries independently of private browser rehearsals.
create table public.phone_calls (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  employee_id uuid not null,
  carrier text not null check (length(carrier) between 1 and 64),
  carrier_call_id text not null check (length(carrier_call_id) between 1 and 128),
  direction text not null check (direction in ('inbound', 'outbound')),
  status text not null check (status in ('ringing', 'answered', 'completed', 'busy', 'failed', 'no_answer')),
  occurred_at timestamptz not null,
  duration_seconds integer check (duration_seconds >= 0),
  foreign key (employee_id, organization_id) references public.ai_employees(id, organization_id) on delete cascade,
  unique (organization_id, carrier, carrier_call_id)
);
create index phone_calls_org_recent_idx on public.phone_calls(organization_id, occurred_at desc, id);
alter table public.phone_calls enable row level security;
revoke all on public.phone_calls from public, anon, authenticated;
grant select on public.phone_calls to authenticated;
create policy phone_calls_workspace_read on public.phone_calls
for select to authenticated using (public.is_org_member(organization_id));

-- The carrier adapter authenticates callbacks before invoking this function.
create function public.record_phone_call_event(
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
        or (saved.status = 'answered' and excluded.status in ('completed','failed')));
$$;
revoke all on function public.record_phone_call_event(uuid,uuid,text,text,text,text,timestamptz,integer) from public, anon, authenticated;
grant execute on function public.record_phone_call_event(uuid,uuid,text,text,text,text,timestamptz,integer) to service_role;
