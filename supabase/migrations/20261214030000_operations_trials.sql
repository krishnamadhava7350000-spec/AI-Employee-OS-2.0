-- Isolated rehearsal data. No grants on customer, carrier or payment records.
create table public.operations_trials (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  revision integer not null check (revision>0),
  state jsonb not null check (jsonb_typeof(state)='object' and state @> '{"schema":1}' and octet_length(state::text)<=16777216),
  updated_at timestamptz not null default now()
);
alter table public.operations_trials enable row level security;
revoke all on public.operations_trials from public,anon,authenticated,service_role;

create function public.operations_read(p_org uuid,p_user uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.memberships where organization_id=p_org and user_id=p_user and role='owner')
  then raise exception 'Owner required' using errcode='42501'; end if;
  return (select jsonb_build_object('revision',revision,'state',state)
    from public.operations_trials where organization_id=p_org);
end;
$$;

create function public.operations_commit(p_org uuid,p_user uuid,p_version integer,p_state jsonb)
returns integer language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.memberships where organization_id=p_org and user_id=p_user and role='owner' for share;
  if not found then raise exception 'Owner required' using errcode='42501'; end if;
  if p_version=0 then
    insert into public.operations_trials(organization_id,revision,state) values (p_org,1,p_state)
      on conflict (organization_id) do nothing;
  else
    update public.operations_trials set revision=revision+1,state=p_state,updated_at=now()
      where organization_id=p_org and revision=p_version;
  end if;
  if not found then raise exception 'Refresh before saving' using errcode='40001'; end if;
  return p_version+1;
end;
$$;
revoke all on function public.operations_read(uuid,uuid),public.operations_commit(uuid,uuid,integer,jsonb)
 from public,anon,authenticated;
grant execute on function public.operations_read(uuid,uuid),public.operations_commit(uuid,uuid,integer,jsonb) to service_role;

create function public.launch_readiness_operations() returns boolean language sql stable set search_path='' as $$
 select public.launch_readiness_workflows()
  and (select relrowsecurity from pg_class where oid='public.operations_trials'::regclass)
  and not has_table_privilege('authenticated','public.operations_trials','SELECT')
  and not has_function_privilege('authenticated','public.operations_commit(uuid,uuid,integer,jsonb)','EXECUTE')
  and not has_function_privilege('anon','public.operations_read(uuid,uuid)','EXECUTE')
  and has_function_privilege('service_role','public.operations_read(uuid,uuid)','EXECUTE')
  and has_function_privilege('service_role','public.operations_commit(uuid,uuid,integer,jsonb)','EXECUTE');
$$;
revoke all on function public.launch_readiness_operations() from public,anon,authenticated;
grant execute on function public.launch_readiness_operations() to service_role;
