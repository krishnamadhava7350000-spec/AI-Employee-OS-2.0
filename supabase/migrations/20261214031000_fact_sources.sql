-- Record provenance without keeping the original recording, image or page.
alter table public.reviewed_facts add column source_kind text not null default 'text'
  check (source_kind in ('text','image','voice','website')),
  add column source_digest text check (source_digest ~ '^[0-9a-f]{64}$'),
  add constraint reviewed_fact_source_check check ((source_kind='text')=(source_digest is null));

create function public.propose_source_facts(p_org uuid,p_items text[],p_kind text,p_digest text)
returns void language plpgsql security definer set search_path='' as $$
declare ids uuid[];
begin
  if public.is_org_admin(p_org) is not true then raise exception 'Manager required' using errcode='42501'; end if;
  if (p_kind in ('image','voice','website') and p_digest ~ '^[0-9a-f]{64}$') is not true
    then raise exception 'Invalid source' using errcode='23514'; end if;
  select array_agg(id) into ids from public.propose_facts(p_org,p_items) as id;
  update public.reviewed_facts set source_kind=p_kind,source_digest=p_digest
    where organization_id=p_org and id=any(ids);
end;
$$;
revoke all on function public.propose_source_facts(uuid,text[],text,text) from public,anon;
grant execute on function public.propose_source_facts(uuid,text[],text,text) to authenticated;

create function public.launch_readiness_sources() returns boolean language sql stable set search_path='' as $$
 select public.launch_readiness_operations()
   and (select count(*)=2 from pg_attribute where attrelid='public.reviewed_facts'::regclass
     and not attisdropped and attname in ('source_kind','source_digest'))
   and has_function_privilege('authenticated','public.propose_source_facts(uuid,text[],text,text)','EXECUTE')
   and not has_function_privilege('anon','public.propose_source_facts(uuid,text[],text,text)','EXECUTE');
$$;
revoke all on function public.launch_readiness_sources() from public,anon,authenticated;
grant execute on function public.launch_readiness_sources() to service_role;
