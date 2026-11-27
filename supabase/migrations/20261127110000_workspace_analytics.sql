create index conversations_org_started_idx on public.conversations (organization_id, started_at);
create index brain_actions_org_verified_completion_idx on public.brain_actions (organization_id, updated_at)
  where status = 'executed' and execution_result @> '{"verified":true}'::jsonb
    and tool_name in ('request_human_handoff', 'book_calendar_slot');

create function public.workspace_analytics(p_org uuid, p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_as_of timestamptz := statement_timestamp();
  v_today date := (v_as_of at time zone 'Asia/Kolkata')::date;
  v_start_date date;
  v_start timestamptz;
  v_report jsonb;
begin
  if not public.is_org_admin(p_org) then
    raise exception 'Workspace analytics requires an owner or admin' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'Invalid analytics period' using errcode = '22023';
  end if;

  v_start_date := v_today - (p_days - 1);
  v_start := v_start_date::timestamp at time zone 'Asia/Kolkata';

  with conversations_in_range as materialized (
    select c.employee_id, c.channel, (c.started_at at time zone 'Asia/Kolkata')::date as day
    from public.conversations c
    where c.organization_id = p_org and c.started_at >= v_start and c.started_at <= v_as_of
  ), daily as (
    select day, count(*) filter (where channel = 'web') as web, count(*) filter (where channel = 'phone') as phone
    from conversations_in_range group by day
  ), employee_conversations as (
    select employee_id, count(*) filter (where channel = 'web') as web,
      count(*) filter (where channel = 'phone') as phone, count(*) filter (where channel = 'internal') as playground
    from conversations_in_range group by employee_id
  ), actions as (
    select a.employee_id, count(*) as verified_actions
    from public.brain_actions a join public.conversations c
      on c.id = a.conversation_id and c.organization_id = a.organization_id
    where a.organization_id = p_org and c.channel in ('web', 'phone')
      and a.status = 'executed' and a.execution_result @> '{"verified":true}'::jsonb
      and a.tool_name in ('request_human_handoff', 'book_calendar_slot')
      and a.updated_at >= v_start and a.updated_at <= v_as_of
    group by a.employee_id
  ), imported_calls as (
    -- Call detail imports and live leg events use different identifiers. Use a
    -- single source for call totals and count durations only when reported.
    select employee_id, count(*) as completed, count(duration_seconds) as timed, sum(duration_seconds) as seconds
    from public.phone_calls
    where organization_id = p_org and carrier = 'exotel' and status = 'completed'
      and occurred_at >= v_start and occurred_at <= v_as_of
    group by employee_id
  ), employee_totals as (
    select e.id, e.name, coalesce(c.web, 0) as web, coalesce(c.phone, 0) as phone,
      coalesce(c.playground, 0) as playground, coalesce(a.verified_actions, 0) as verified_actions,
      coalesce(i.completed, 0) as completed_calls, coalesce(i.timed, 0) as timed_calls, i.seconds as call_seconds
    from public.ai_employees e
    left join employee_conversations c on c.employee_id = e.id
    left join actions a on a.employee_id = e.id
    left join imported_calls i on i.employee_id = e.id
    where e.organization_id = p_org and (c.employee_id is not null or a.employee_id is not null or i.employee_id is not null)
  )
  select jsonb_build_object(
    'start_date', v_start_date, 'end_date', v_today,
    'days', (select jsonb_agg(jsonb_build_object(
      'day', v_start_date + days.offset_days, 'web', coalesce(d.web, 0), 'phone', coalesce(d.phone, 0))
      order by days.offset_days)
      from generate_series(0, p_days - 1) as days(offset_days)
      left join daily d on d.day = v_start_date + days.offset_days),
    'employees', (select coalesce(jsonb_agg(to_jsonb(e) order by (e.web + e.phone) desc, e.name, e.id), '[]'::jsonb)
      from employee_totals e)
  ) into v_report;
  return v_report;
end;
$$;

revoke all on function public.workspace_analytics(uuid, integer) from public, anon, authenticated;
grant execute on function public.workspace_analytics(uuid, integer) to authenticated;
