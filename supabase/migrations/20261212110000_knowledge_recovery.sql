-- Index work in private batches. Readers keep the last completed generation
-- until one transaction installs its replacement. Existing ready rows stay valid.
alter table public.knowledge_documents
  add column indexing_run uuid,
  add column indexing_expires_at timestamptz;

create table public.knowledge_index_batches (
  document_id uuid not null references public.knowledge_documents(id) on delete cascade,
  run_id uuid not null,
  first_chunk integer not null check (first_chunk between 0 and 1999),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 40),
  primary key (document_id, run_id, first_chunk)
);
alter table public.knowledge_index_batches enable row level security;
revoke all on public.knowledge_index_batches from public, anon, authenticated, service_role;

create function public.claim_knowledge_index(
  p_org uuid, p_title text, p_source public.knowledge_source, p_file jsonb,
  p_checksum text, p_content text, p_model text, p_run uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  doc public.knowledge_documents%rowtype;
begin
  if not public.is_org_admin(p_org) then raise insufficient_privilege; end if;
  if p_run is null or p_model is null or btrim(p_model) = '' or p_checksum is null then
    raise exception 'Missing indexing identity' using errcode = '22023';
  end if;

  insert into public.knowledge_documents
    (organization_id,title,source_type,file_name,mime_type,size_bytes,checksum,content,indexing_run,indexing_expires_at)
  values
    (p_org,p_title,p_source,p_file->>'fileName',p_file->>'mimeType',(p_file->>'sizeBytes')::integer,
     p_checksum,p_content,p_run,clock_timestamp() + interval '15 minutes')
  on conflict (organization_id, checksum) where checksum is not null do nothing
  returning * into doc;
  if found then return jsonb_build_object('state','claimed','id',doc.id); end if;

  select * into strict doc from public.knowledge_documents
    where organization_id = p_org and checksum = p_checksum for update;
  if doc.status = 'ready' and doc.embedding_model = p_model then
    return jsonb_build_object('state','duplicate','id',doc.id,'count',doc.chunk_count,'model',doc.embedding_model);
  end if;
  if doc.indexing_expires_at > clock_timestamp() or
    (doc.status = 'processing' and doc.indexing_run is null and doc.updated_at > clock_timestamp() - interval '15 minutes') then
    return jsonb_build_object('state','busy');
  end if;

  delete from public.knowledge_index_batches where document_id = doc.id;
  update public.knowledge_documents set
    indexing_run = p_run, indexing_expires_at = clock_timestamp() + interval '15 minutes',
    status = case when status = 'ready' then status else 'processing'::public.knowledge_status end,
    error_message = null where id = doc.id;
  return jsonb_build_object('state','claimed','id',doc.id);
end;
$$;

create function public.stage_knowledge_batch(
  p_org uuid, p_doc uuid, p_run uuid, p_first integer, p_items jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) then raise insufficient_privilege; end if;
  update public.knowledge_documents set indexing_expires_at = clock_timestamp() + interval '15 minutes'
    where organization_id = p_org and id = p_doc and indexing_run = p_run
      and indexing_expires_at > clock_timestamp();
  if not found then return false; end if;
  insert into public.knowledge_index_batches(document_id, run_id, first_chunk, items)
    values(p_doc,p_run,p_first,p_items)
    on conflict(document_id,run_id,first_chunk) do update set items = excluded.items;
  return true;
end;
$$;

create function public.finish_knowledge_index(
  p_org uuid, p_doc uuid, p_run uuid, p_model text, p_count integer
) returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare installed integer;
begin
  if not public.is_org_admin(p_org) then raise insufficient_privilege; end if;
  perform 1 from public.knowledge_documents where organization_id=p_org and id=p_doc and indexing_run=p_run
    and indexing_expires_at > clock_timestamp() for update;
  if not found then return false; end if;
  if p_count is null or p_count not between 1 and 2000 or coalesce(btrim(p_model),'')='' then
    raise exception 'Invalid index publication' using errcode='22023';
  end if;

  delete from public.knowledge_chunks where organization_id=p_org and document_id=p_doc;
  insert into public.knowledge_chunks(organization_id,document_id,chunk_index,content,token_count,embedding,embedding_model)
    select p_org,p_doc,b.first_chunk + i.n::integer - 1,i.item->>'content',(i.item->>'token_count')::integer,
      (i.item->>'embedding')::vector(1536),p_model
    from public.knowledge_index_batches b cross join lateral jsonb_array_elements(b.items) with ordinality i(item,n)
    where b.document_id=p_doc and b.run_id=p_run;
  get diagnostics installed = row_count;
  if installed <> p_count or exists (select 1 from public.knowledge_chunks
      where document_id=p_doc and (chunk_index >= p_count or embedding is null)) then
    raise exception 'Incomplete index batches' using errcode='22023';
  end if;
  update public.knowledge_documents set status='ready',chunk_count=installed,embedding_model=p_model,
    error_message=null,indexing_run=null,indexing_expires_at=null where id=p_doc;
  delete from public.knowledge_index_batches where document_id=p_doc and run_id=p_run;
  return true;
end;
$$;

create function public.abort_knowledge_index(
  p_org uuid, p_doc uuid, p_run uuid, p_message text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) then raise insufficient_privilege; end if;
  update public.knowledge_documents set indexing_run=null,indexing_expires_at=null,
    status = case when status='ready' then status else 'failed'::public.knowledge_status end,
    error_message=left(coalesce(nullif(btrim(p_message),''),'Indexing failed.'),500)
    where organization_id=p_org and id=p_doc and indexing_run=p_run;
  if not found then return false; end if;
  delete from public.knowledge_index_batches where document_id=p_doc and run_id=p_run;
  return true;
end;
$$;

revoke all on function public.claim_knowledge_index(uuid,text,public.knowledge_source,jsonb,text,text,text,uuid),
  public.stage_knowledge_batch(uuid,uuid,uuid,integer,jsonb), public.finish_knowledge_index(uuid,uuid,uuid,text,integer),
  public.abort_knowledge_index(uuid,uuid,uuid,text) from public, anon, service_role;
grant execute on function public.claim_knowledge_index(uuid,text,public.knowledge_source,jsonb,text,text,text,uuid),
  public.stage_knowledge_batch(uuid,uuid,uuid,integer,jsonb), public.finish_knowledge_index(uuid,uuid,uuid,text,integer),
  public.abort_knowledge_index(uuid,uuid,uuid,text) to authenticated;

-- Only the existing, permission-checked entry points can invoke this helper.
create function public.rank_employee_knowledge(
  employee public.ai_employees, p_embedding vector(1536), p_embedding_model text, p_query text, p_limit integer
) returns table(chunk_id uuid,document_id uuid,document_title text,content text,similarity real)
language sql stable set search_path = public, extensions as $$
  with candidate as (
    select c.id,c.document_id,d.title,c.content,c.chunk_index,
      case when c.embedding_model = p_embedding_model and p_embedding is not null and c.embedding is not null
        then 1 - (c.embedding <=> p_embedding) end as cosine,
      case when nullif(btrim(p_query), '') is not null then
        ts_rank_cd(to_tsvector('simple', d.title) || c.search_vector, websearch_to_tsquery('simple', p_query))
        else 0 end as lexical
    from public.knowledge_chunks c
    join public.knowledge_documents d on d.id=c.document_id and d.organization_id=c.organization_id
    where d.organization_id=(employee).organization_id and d.status='ready'
      and ((employee).knowledge_access='all' or ((employee).knowledge_access='selected' and exists(
        select 1 from public.employee_knowledge_scopes s where s.employee_id=(employee).id and s.document_id=d.id)))
  )
  select c.id,c.document_id,c.title,c.content,
    (c.lexical + case when c.cosine between 0.55 and 1.00001 then c.cosine else 0 end)::real as score
  from candidate c where c.lexical > 0 or c.cosine between 0.55 and 1.00001
  order by score desc,c.chunk_index,c.id limit least(greatest(coalesce(p_limit,6),1),20);
$$;
revoke all on function public.rank_employee_knowledge(public.ai_employees,vector,text,text,integer)
  from public, anon, authenticated, service_role;

create or replace function public.match_employee_knowledge(
  p_employee_id uuid, p_embedding vector(1536), p_embedding_model text, p_query text, p_limit integer default 6
) returns table(chunk_id uuid,document_id uuid,document_title text,content text,similarity real)
language sql stable security definer set search_path = public, extensions as $$
  select m.* from public.ai_employees e
  cross join lateral public.rank_employee_knowledge(e,p_embedding,p_embedding_model,p_query,p_limit) m
  where e.id=p_employee_id and public.is_org_member(e.organization_id);
$$;

create or replace function public.match_public_employee_knowledge(
  p_public_id uuid, p_embedding vector(1536), p_embedding_model text, p_query text, p_limit integer default 6
) returns table(chunk_id uuid,document_id uuid,document_title text,content text,similarity real)
language sql stable security definer set search_path = public, extensions as $$
  select m.* from public.ai_employees e
  cross join lateral public.rank_employee_knowledge(e,p_embedding,p_embedding_model,p_query,p_limit) m
  where e.public_id=p_public_id and e.status='active';
$$;

create or replace function public.match_employee_knowledge_service(
  p_employee_id uuid, p_embedding vector(1536), p_embedding_model text, p_query text, p_limit integer default 6
) returns table(chunk_id uuid,document_id uuid,document_title text,content text,similarity real)
language sql stable security definer set search_path = public, extensions as $$
  select m.* from public.ai_employees e
  cross join lateral public.rank_employee_knowledge(e,p_embedding,p_embedding_model,p_query,p_limit) m
  where e.id=p_employee_id;
$$;
