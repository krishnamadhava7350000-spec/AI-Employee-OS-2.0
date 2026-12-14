-- A separate manager-reviewed library. Existing documents retain their own limits.
create table public.reviewed_facts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  content text not null check (length(btrim(content)) between 1 and 1000 and length(content)<=1000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  reviewed_at timestamptz,
  reviewed_by uuid,
  search_vector tsvector generated always as (to_tsvector('simple',content)) stored,
  check ((status='pending') = (reviewed_at is null and reviewed_by is null))
);
create index reviewed_facts_scope_idx on public.reviewed_facts(organization_id,status,created_at desc);
alter table public.reviewed_facts enable row level security;
revoke all on public.reviewed_facts from public,anon,authenticated,service_role;
grant select on public.reviewed_facts to authenticated,service_role;
create policy fact_managers on public.reviewed_facts for select to authenticated
using (public.is_org_admin(organization_id));

create function public.propose_facts(p_org uuid,p_items text[]) returns setof uuid
language plpgsql security definer set search_path='' as $$
declare
  n integer;
  chars integer;
begin
  if public.is_org_admin(p_org) is not true then raise exception 'Manager required' using errcode='42501'; end if;
  if (cardinality(p_items) between 1 and 500 and array_ndims(p_items)=1) is not true or
      exists(select 1 from unnest(p_items) x where x is null or x !~ '[^[:space:]]' or length(x)>1000) then
    raise exception 'Each fact must have 1 to 1000 characters' using errcode='23514';
  end if;
  -- Serialize concurrent importers in this workspace. Pending facts reserve capacity.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 4017));
  select count(*),coalesce(sum(length(content)),0) into n,chars
    from public.reviewed_facts where organization_id=p_org and status<>'rejected';
  if n+cardinality(p_items)>500 or chars+(select sum(length(x)) from unnest(p_items) x)>30000 then
    raise exception 'Library limit reached' using errcode='23514';
  end if;
  return query insert into public.reviewed_facts(organization_id,content)
    select p_org,item from unnest(p_items) item returning id;
end;
$$;

create function public.review_fact(p_org uuid,p_id uuid,p_approve boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if public.is_org_admin(p_org) is not true then raise exception 'Manager required' using errcode='42501'; end if;
  update public.reviewed_facts set status=case when p_approve then 'approved' else 'rejected' end,
    reviewed_by=auth.uid(),reviewed_at=now()
  where id=p_id and organization_id=p_org and p_approve is not null
    and (status='pending' or (not p_approve and status='approved'));
  if not found then raise exception 'Fact unavailable' using errcode='40001'; end if;
end;
$$;
revoke all on function public.propose_facts(uuid,text[]),public.review_fact(uuid,uuid,boolean) from public,anon;
grant execute on function public.propose_facts(uuid,text[]),public.review_fact(uuid,uuid,boolean) to authenticated;

create or replace function public.rank_employee_knowledge(
  employee public.ai_employees, p_embedding vector(1536), p_embedding_model text, p_query text, p_limit integer
) returns table(chunk_id uuid,document_id uuid,document_title text,content text,similarity real)
language sql stable set search_path = public, extensions as $$
  with asked as (
    select string_agg(distinct word, ' | ') as query from unnest(
      tsvector_to_array(to_tsvector('simple', coalesce(p_query, '')))
    ) as word
    -- Filler words such as "the" would otherwise match every document.
    where to_tsvector('english', word) <> ''::tsvector
  ),
  candidate as (
    select c.id,c.document_id,d.title,c.content,c.chunk_index,
      case when c.embedding_model = p_embedding_model and p_embedding is not null and c.embedding is not null
        then 1 - (c.embedding <=> p_embedding) end as cosine,
      case when (select query from asked) is not null then
        ts_rank_cd(to_tsvector('simple', d.title) || c.search_vector,
          to_tsquery('simple', (select query from asked)))
        else 0 end as lexical
    from public.knowledge_chunks c
    join public.knowledge_documents d on d.id=c.document_id and d.organization_id=c.organization_id
    where d.organization_id=(employee).organization_id and d.status='ready'
      and ((employee).knowledge_access='all' or ((employee).knowledge_access='selected' and exists(
        select 1 from public.employee_knowledge_scopes s where s.employee_id=(employee).id and s.document_id=d.id)))
  )
  select ranked.id,ranked.doc_id,ranked.title,ranked.content,ranked.score
  from (
    select c.id,c.document_id as doc_id,c.title,c.content,
    (c.lexical + case when c.cosine between 0.55 and 1.00001 then c.cosine else 0 end)::real as score,c.chunk_index
  from candidate c where c.lexical > 0 or c.cosine between 0.55 and 1.00001
    union all
    select f.id,f.id,'Approved fact'::text,f.content,
      (1.0 + ts_rank_cd(f.search_vector,to_tsquery('simple',asked.query)))::real,0
    from public.reviewed_facts f cross join asked
    where f.organization_id=(employee).organization_id and (employee).knowledge_access='all'
      and f.status='approved' and asked.query is not null and f.search_vector @@ to_tsquery('simple',asked.query)
  ) ranked
  order by ranked.score desc,ranked.chunk_index,ranked.id limit least(greatest(coalesce(p_limit,6),1),20);
$$;
revoke all on function public.rank_employee_knowledge(public.ai_employees,vector,text,text,integer)
  from public, anon, authenticated, service_role;

create function public.launch_readiness_profiles_facts() returns boolean
language sql stable set search_path='' as $$
  select public.launch_readiness_employee_brief()
    and (select count(*)=2 from pg_catalog.pg_class where relnamespace='public'::regnamespace
         and relname in ('employee_revisions','reviewed_facts') and relrowsecurity)
    and (select count(*)=2 from pg_catalog.pg_trigger where tgenabled in ('O','A') and
        ((tgrelid='public.ai_employees'::regclass and tgname='employee_revision_capture') or
         (tgrelid='public.conversations'::regclass and tgname='conversation_pin')))
    and exists(select 1 from pg_catalog.pg_proc where pronamespace='public'::regnamespace
        and proname='rank_employee_knowledge' and prosrc like '%public.reviewed_facts%')
    and to_regprocedure('public.release_employee_profile(uuid,uuid,integer,timestamptz)') is not null
    and to_regprocedure('public.stage_employee_profile(uuid,uuid,timestamptz,jsonb)') is not null
    and to_regprocedure('public.review_fact(uuid,uuid,boolean)') is not null
    and to_regprocedure('public.propose_facts(uuid,text[])') is not null;
$$;
revoke all on function public.launch_readiness_profiles_facts() from public,anon,authenticated;
grant execute on function public.launch_readiness_profiles_facts() to service_role;
