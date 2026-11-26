create table public.calendar_bookings (
  action_key uuid primary key references public.brain_actions(idempotency_key),
  organization_id uuid not null references public.organizations(id),
  calendar_key text not null check (length(calendar_key)=64),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  state text not null default 'held' check (state in ('held','booked','rejected','uncertain')),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index calendar_booking_slots on public.calendar_bookings (calendar_key, starts_at)
  where state in ('held','booked','uncertain');
alter table public.calendar_bookings enable row level security;
revoke all on public.calendar_bookings from public,anon,authenticated,service_role;

create function public.calendar_slot_clear(p_calendar text,p_start timestamptz,p_end timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
  select not exists (
    select 1 from public.calendar_bookings
    where calendar_key=p_calendar and state in ('held','booked','uncertain')
      and starts_at < p_end and ends_at > p_start
  );
$$;

create function public.reserve_calendar_booking(
  p_key uuid,p_org uuid,p_employee uuid,p_conversation uuid,p_calendar text,p_start timestamptz,p_end timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_start <= now() or p_end-p_start not between interval '15 minutes' and interval '8 hours' then return false; end if;
  if not exists (
    select 1 from public.brain_actions
    where idempotency_key=p_key and organization_id=p_org and employee_id=p_employee
      and conversation_id=p_conversation and tool_name='book_calendar_slot'
      and status='executing' and confirmed_at is not null and lease_expires_at > now()
      and (arguments->>'start')::timestamptz=p_start and (arguments->>'end')::timestamptz=p_end
  ) then return false; end if;

  -- Serialize overlapping requests for the configured calendar before any provider write.
  perform pg_advisory_xact_lock(hashtextextended(p_calendar,0));
  if not public.calendar_slot_clear(p_calendar,p_start,p_end) then return false; end if;
  insert into public.calendar_bookings (action_key,organization_id,calendar_key,starts_at,ends_at)
    values (p_key,p_org,p_calendar,p_start,p_end) on conflict do nothing;
  return found;
end;
$$;

create function public.finish_calendar_booking(p_key uuid,p_org uuid,p_state text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_state is null or p_state not in ('booked','rejected','uncertain') then return false; end if;
  update public.calendar_bookings set state=p_state
    where action_key=p_key and organization_id=p_org and state='held';
  return found;
end;
$$;

revoke all on function public.calendar_slot_clear(text,timestamptz,timestamptz),
  public.reserve_calendar_booking(uuid,uuid,uuid,uuid,text,timestamptz,timestamptz),
  public.finish_calendar_booking(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.calendar_slot_clear(text,timestamptz,timestamptz),
  public.reserve_calendar_booking(uuid,uuid,uuid,uuid,text,timestamptz,timestamptz),
  public.finish_calendar_booking(uuid,uuid,text) to service_role;
