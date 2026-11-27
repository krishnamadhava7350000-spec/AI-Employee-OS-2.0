alter table public.provider_usage_events
  add column gateway_request_id text
    check (gateway_request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$');

create function public.provider_usage_reconciliation_sample(p_org uuid, p_limit integer)
returns table (gateway_request_id text, kind text, input_tokens integer, output_tokens integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or p_limit is null or p_limit not between 1 and 25 then
    raise exception 'Invalid usage reconciliation scope' using errcode = '22023';
  end if;

  return query
    select r.gateway_request_id, r.kind, r.input_tokens, r.output_tokens
    from public.provider_usage_events r
    where r.organization_id = p_org and r.provider = 'experiential-labs'
    order by r.recorded_at desc, r.request_id, r.kind, r.part
    limit p_limit;
end;
$$;

revoke all on function public.provider_usage_reconciliation_sample(uuid, integer) from public, anon, authenticated;
grant execute on function public.provider_usage_reconciliation_sample(uuid, integer) to service_role;
