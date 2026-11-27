create index provider_usage_gateway_request_idx on public.provider_usage_events (gateway_request_id)
  where gateway_request_id is not null;

create table public.provider_cost_settlements (
  gateway_request_id text primary key,
  organization_id uuid not null,
  request_id uuid not null,
  kind text not null,
  part integer not null,
  cost_nano_usd bigint check (cost_nano_usd >= 0),
  has_external_estimate boolean not null,
  imported_at timestamptz not null default now(),
  unique (organization_id, request_id, kind, part),
  foreign key (organization_id, request_id, kind, part)
    references public.provider_usage_events (organization_id, request_id, kind, part) on delete cascade
);
alter table public.provider_cost_settlements enable row level security;
revoke all on public.provider_cost_settlements from public, anon, authenticated, service_role;

-- Return only unambiguous gateway IDs attributable to this workspace.
create function public.match_provider_cost_ids(p_org uuid, p_ids text[])
returns setof text language sql stable security definer set search_path = '' as $$
  select r.gateway_request_id
  from public.provider_usage_events r
  where r.organization_id = p_org and r.provider = 'experiential-labs'
    and cardinality(p_ids) between 1 and 2000 and r.gateway_request_id = any(p_ids)
    and (select count(*) from public.provider_usage_events d where d.gateway_request_id = r.gateway_request_id) = 1;
$$;

create function public.import_provider_costs(p_org uuid, p_events jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if p_org is null or jsonb_typeof(p_events) is distinct from 'array'
    or jsonb_array_length(p_events) not between 1 and 2000 then
    raise exception 'Invalid cost import' using errcode = '22023';
  end if;

  with incoming as materialized (
    select * from jsonb_to_recordset(p_events)
      as e(gateway_request_id text, cost_nano_usd bigint, has_external_estimate boolean)
  ), matched as (
    select public.match_provider_cost_ids(p_org, array(select e.gateway_request_id from incoming e)) as id
  )
  insert into public.provider_cost_settlements
    (gateway_request_id, organization_id, request_id, kind, part, cost_nano_usd, has_external_estimate)
    select r.gateway_request_id, r.organization_id, r.request_id, r.kind, r.part, e.cost_nano_usd, e.has_external_estimate
    from matched m join incoming e on e.gateway_request_id = m.id
    join public.provider_usage_events r on r.gateway_request_id = m.id and r.organization_id = p_org
    on conflict (gateway_request_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.workspace_provider_cost_review(p_org uuid, p_month text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_month timestamp := date_trunc('month', statement_timestamp() at time zone 'UTC');
  v_start timestamptz;
  v_end timestamptz;
  v_review jsonb;
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Cost review requires a workspace owner' using errcode = '42501';
  end if;
  if p_month is null or p_month not in ('current', 'previous') then
    raise exception 'Invalid billing month' using errcode = '22023';
  end if;
  if p_month = 'previous' then v_month := v_month - interval '1 month'; end if;
  v_start := v_month at time zone 'UTC';
  v_end := (v_month + interval '1 month') at time zone 'UTC';

  select jsonb_build_object('month_start', v_month::date, 'activity',
    coalesce(jsonb_agg(to_jsonb(r) order by r.kind), '[]'::jsonb))
  into v_review from (
    select u.kind, count(*) as recorded, count(s.gateway_request_id) as settled,
      count(s.cost_nano_usd) as priced, count(*) filter (where s.has_external_estimate) as external_estimates,
      sum(s.cost_nano_usd)::text as charged_nano_usd
    from public.provider_usage_events u
    left join public.provider_cost_settlements s
      on s.organization_id = u.organization_id and s.request_id = u.request_id and s.kind = u.kind and s.part = u.part
    where u.organization_id = p_org and u.provider = 'experiential-labs'
      and u.recorded_at >= v_start and u.recorded_at < least(v_end, statement_timestamp())
    group by u.kind
  ) r;
  return v_review;
end;
$$;

revoke all on function public.match_provider_cost_ids(uuid, text[]), public.import_provider_costs(uuid, jsonb),
  public.workspace_provider_cost_review(uuid, text) from public, anon, authenticated;
grant execute on function public.match_provider_cost_ids(uuid, text[]), public.import_provider_costs(uuid, jsonb) to service_role;
grant execute on function public.workspace_provider_cost_review(uuid, text) to authenticated;
