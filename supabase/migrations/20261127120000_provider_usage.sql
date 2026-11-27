create table public.provider_usage_events (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  request_id uuid not null,
  kind text not null check (kind in ('chat', 'knowledge_query', 'knowledge_indexing')),
  part integer not null check (part >= 0),
  employee_id uuid,
  provider text not null check (provider ~ '^[A-Za-z0-9][A-Za-z0-9._/:-]{0,127}$'),
  model text not null check (model ~ '^[A-Za-z0-9][A-Za-z0-9._/:-]{0,127}$'),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  recorded_at timestamptz not null default now(),
  primary key (organization_id, request_id, kind, part),
  foreign key (employee_id, organization_id) references public.ai_employees(id, organization_id)
    on delete set null (employee_id),
  check (kind = 'chat' or output_tokens is null)
);

create index provider_usage_events_org_recorded_idx
  on public.provider_usage_events (organization_id, recorded_at);
alter table public.provider_usage_events enable row level security;
revoke all on public.provider_usage_events from public, anon, authenticated, service_role;
grant insert on public.provider_usage_events to service_role;
grant select (organization_id, request_id, kind, part) on public.provider_usage_events to service_role;

create function public.workspace_provider_usage(p_org uuid, p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_as_of timestamptz := statement_timestamp();
  v_today date := (v_as_of at time zone 'Asia/Kolkata')::date;
  v_start timestamptz;
  v_report jsonb;
begin
  if not public.is_org_admin(p_org) then
    raise exception 'Workspace usage requires an owner or admin' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'Invalid analytics period' using errcode = '22023';
  end if;
  v_start := (v_today - (p_days - 1))::timestamp at time zone 'Asia/Kolkata';

  select coalesce(jsonb_agg(to_jsonb(u) order by u.responses desc, u.employee_name, u.employee_id, u.kind, u.provider, u.model), '[]'::jsonb)
  into v_report from (
    select r.employee_id, e.name as employee_name, r.kind, r.provider, r.model,
      count(*) as responses, count(r.input_tokens) as input_reported, count(r.output_tokens) as output_reported,
      sum(r.input_tokens) as input_tokens, sum(r.output_tokens) as output_tokens
    from public.provider_usage_events r
    left join public.ai_employees e on e.id = r.employee_id and e.organization_id = r.organization_id
    where r.organization_id = p_org and r.recorded_at >= v_start and r.recorded_at <= v_as_of
    group by r.employee_id, e.name, r.kind, r.provider, r.model
  ) u;
  return v_report;
end;
$$;

revoke all on function public.workspace_provider_usage(uuid, integer) from public, anon, authenticated;
grant execute on function public.workspace_provider_usage(uuid, integer) to authenticated;
