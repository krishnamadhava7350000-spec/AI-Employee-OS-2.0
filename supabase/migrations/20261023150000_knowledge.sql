-- AI Employee OS — Phase 3: knowledge base
-- Documents, extracted text, chunks, pgvector embeddings, employee-level
-- access scopes and hybrid (vector + keyword) retrieval.
--
-- The original uploaded file is not retained in this phase; only validated,
-- extracted text is stored. Object storage arrives with a later phase.

create extension if not exists vector;

create type public.knowledge_source as enum ('text', 'upload');
create type public.knowledge_status as enum ('processing', 'ready', 'failed');

create table public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  title text not null,
  source_type public.knowledge_source not null,
  file_name text,
  mime_type text,
  size_bytes integer,
  checksum text,
  content text not null,
  status public.knowledge_status not null default 'processing',
  error_message text,
  embedding_model text,
  chunk_count integer not null default 0,
  created_by uuid not null default auth.uid()
    references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint knowledge_documents_id_org_unique unique (id, organization_id),
  constraint knowledge_documents_title_length
    check (char_length(btrim(title)) between 2 and 160),
  constraint knowledge_documents_content_length
    check (char_length(content) between 20 and 1000000),
  constraint knowledge_documents_size_positive
    check (size_bytes is null or size_bytes between 1 and 5242880),
  constraint knowledge_documents_chunk_count
    check (chunk_count between 0 and 5000),
  constraint knowledge_documents_ready_has_chunks
    check (status <> 'ready' or chunk_count > 0),
  constraint knowledge_documents_failed_has_message
    check (status <> 'failed' or (error_message is not null and btrim(error_message) <> ''))
);

create unique index knowledge_documents_org_checksum_idx
  on public.knowledge_documents (organization_id, checksum)
  where checksum is not null;

create index knowledge_documents_org_created_idx
  on public.knowledge_documents (organization_id, created_at desc);

create trigger knowledge_documents_set_updated_at
before update on public.knowledge_documents
for each row execute function public.set_updated_at();

create table public.knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  document_id uuid not null,
  chunk_index integer not null,
  content text not null,
  token_count integer not null,
  embedding vector(1536),
  embedding_model text,
  search_vector tsvector generated always as (
    to_tsvector('simple'::regconfig, content)
  ) stored,
  created_at timestamptz not null default now(),

  constraint knowledge_chunks_document_fk
    foreign key (document_id, organization_id)
    references public.knowledge_documents (id, organization_id)
    on delete cascade,
  constraint knowledge_chunks_index_nonnegative check (chunk_index >= 0),
  constraint knowledge_chunks_token_count check (token_count between 1 and 8000),
  constraint knowledge_chunks_content_length
    check (char_length(content) between 1 and 12000),
  constraint knowledge_chunks_document_index_unique unique (document_id, chunk_index)
);

create index knowledge_chunks_document_idx
  on public.knowledge_chunks (document_id, chunk_index);

create index knowledge_chunks_search_idx
  on public.knowledge_chunks using gin (search_vector);

create index knowledge_chunks_embedding_idx
  on public.knowledge_chunks using hnsw (embedding vector_cosine_ops)
  where embedding is not null;

-- Explicit employee-level knowledge scoping. Only consulted when the employee
-- is set to 'selected'; the composite foreign keys make a cross-tenant link
-- impossible even if a server-side bug supplies mismatched ids.
create table public.employee_knowledge_scopes (
  employee_id uuid not null,
  document_id uuid not null,
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  created_at timestamptz not null default now(),

  primary key (employee_id, document_id),
  constraint employee_knowledge_scopes_employee_fk
    foreign key (employee_id, organization_id)
    references public.ai_employees (id, organization_id)
    on delete cascade,
  constraint employee_knowledge_scopes_document_fk
    foreign key (document_id, organization_id)
    references public.knowledge_documents (id, organization_id)
    on delete cascade
);

create index employee_knowledge_scopes_document_idx
  on public.employee_knowledge_scopes (document_id);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.knowledge_documents enable row level security;
alter table public.knowledge_chunks enable row level security;
alter table public.employee_knowledge_scopes enable row level security;

create policy knowledge_documents_select_members
on public.knowledge_documents
for select
to authenticated
using (public.is_org_member(organization_id));

create policy knowledge_documents_insert_managers
on public.knowledge_documents
for insert
to authenticated
with check (
  public.is_org_admin(organization_id)
  and created_by = auth.uid()
);

create policy knowledge_documents_update_managers
on public.knowledge_documents
for update
to authenticated
using (public.is_org_admin(organization_id))
with check (public.is_org_admin(organization_id));

create policy knowledge_documents_delete_managers
on public.knowledge_documents
for delete
to authenticated
using (public.is_org_admin(organization_id));

create policy knowledge_chunks_select_members
on public.knowledge_chunks
for select
to authenticated
using (public.is_org_member(organization_id));

create policy knowledge_chunks_insert_managers
on public.knowledge_chunks
for insert
to authenticated
with check (public.is_org_admin(organization_id));

create policy knowledge_chunks_update_managers
on public.knowledge_chunks
for update
to authenticated
using (public.is_org_admin(organization_id))
with check (public.is_org_admin(organization_id));

create policy knowledge_chunks_delete_managers
on public.knowledge_chunks
for delete
to authenticated
using (public.is_org_admin(organization_id));

create policy employee_knowledge_scopes_select_members
on public.employee_knowledge_scopes
for select
to authenticated
using (public.is_org_member(organization_id));

create policy employee_knowledge_scopes_insert_managers
on public.employee_knowledge_scopes
for insert
to authenticated
with check (public.is_org_admin(organization_id));

create policy employee_knowledge_scopes_delete_managers
on public.employee_knowledge_scopes
for delete
to authenticated
using (public.is_org_admin(organization_id));

revoke all on table public.knowledge_documents from anon, authenticated;
revoke all on table public.knowledge_chunks from anon, authenticated;
revoke all on table public.employee_knowledge_scopes from anon, authenticated;

grant select on table public.knowledge_documents to authenticated;
grant select on table public.knowledge_chunks to authenticated;
grant select on table public.employee_knowledge_scopes to authenticated;

grant insert (
  organization_id,
  title,
  source_type,
  file_name,
  mime_type,
  size_bytes,
  checksum,
  content,
  status
) on table public.knowledge_documents to authenticated;

grant update (
  title,
  status,
  error_message,
  embedding_model,
  chunk_count
) on table public.knowledge_documents to authenticated;

grant delete on table public.knowledge_documents to authenticated;

grant insert (
  organization_id,
  document_id,
  chunk_index,
  content,
  token_count,
  embedding,
  embedding_model
) on table public.knowledge_chunks to authenticated;

grant update (
  content,
  token_count,
  embedding,
  embedding_model
) on table public.knowledge_chunks to authenticated;

grant delete on table public.knowledge_chunks to authenticated;

grant insert (
  employee_id,
  document_id,
  organization_id
) on table public.employee_knowledge_scopes to authenticated;

grant delete on table public.employee_knowledge_scopes to authenticated;

grant select, insert, update, delete on table public.knowledge_documents to service_role;
grant select, insert, update, delete on table public.knowledge_chunks to service_role;
grant select, insert, delete on table public.employee_knowledge_scopes to service_role;

-- ---------------------------------------------------------------------------
-- Internal retrieval: caller must be a member of the employee's organization.
-- Hybrid score = cosine similarity + keyword rank. Keyword rank keeps a
-- document findable when an embedding provider is temporarily unavailable.
-- ---------------------------------------------------------------------------
create or replace function public.match_employee_knowledge(
  p_employee_id uuid,
  p_embedding vector(1536),
  p_embedding_model text,
  p_query text,
  p_limit integer default 6
)
returns table (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  content text,
  similarity real
)
language sql
stable
security definer
-- pgvector's operators live in public/extensions, not pg_catalog. All table
-- references below are schema-qualified; built-ins are pg_catalog-qualified.
set search_path = public, extensions
as $$
  with employee as (
    select e.id, e.organization_id, e.knowledge_access
    from public.ai_employees e
    where e.id = p_employee_id
      and public.is_org_member(e.organization_id)
  ),
  allowed_documents as (
    select d.id, d.title
    from public.knowledge_documents d
    join employee e on e.organization_id = d.organization_id
    where d.status = 'ready'
      and (
        e.knowledge_access = 'all'
        or (
          e.knowledge_access = 'selected'
          and exists (
            select 1
            from public.employee_knowledge_scopes s
            where s.employee_id = e.id
              and s.document_id = d.id
          )
        )
      )
  )
  select
    c.id,
    c.document_id,
    d.title,
    c.content,
    (
      case
        when p_embedding is not null and c.embedding is not null
          then 1 - (c.embedding <=> p_embedding)
        else 0
      end
      + case
        when coalesce(btrim(p_query), '') <> ''
          then ts_rank_cd(
            c.search_vector,
            websearch_to_tsquery('simple'::regconfig, p_query)
          )
        else 0
      end
    )::real as similarity
  from public.knowledge_chunks c
  join allowed_documents d on d.id = c.document_id
  where (
      p_embedding is not null
      and c.embedding is not null
      and c.embedding_model = p_embedding_model
    )
    or coalesce(btrim(p_query), '') <> ''
  order by similarity desc, c.chunk_index asc
  limit least(greatest(coalesce(p_limit, 6), 1), 20);
$$;

revoke all on function public.match_employee_knowledge(
  uuid, vector, text, text, integer
) from public;
grant execute on function public.match_employee_knowledge(
  uuid, vector, text, text, integer
) to authenticated;

-- ---------------------------------------------------------------------------
-- Public retrieval: only the server-side service client calls this. It is
-- scoped to an active employee's public id and returns text for grounding,
-- never to the browser directly.
-- ---------------------------------------------------------------------------
create or replace function public.match_public_employee_knowledge(
  p_public_id uuid,
  p_embedding vector(1536),
  p_embedding_model text,
  p_query text,
  p_limit integer default 6
)
returns table (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  content text,
  similarity real
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with employee as (
    select e.id, e.organization_id, e.knowledge_access
    from public.ai_employees e
    where e.public_id = p_public_id
      and e.status = 'active'
  ),
  allowed_documents as (
    select d.id, d.title
    from public.knowledge_documents d
    join employee e on e.organization_id = d.organization_id
    where d.status = 'ready'
      and (
        e.knowledge_access = 'all'
        or (
          e.knowledge_access = 'selected'
          and exists (
            select 1
            from public.employee_knowledge_scopes s
            where s.employee_id = e.id
              and s.document_id = d.id
          )
        )
      )
  )
  select
    c.id,
    c.document_id,
    d.title,
    c.content,
    (
      case
        when p_embedding is not null and c.embedding is not null
          then 1 - (c.embedding <=> p_embedding)
        else 0
      end
      + case
        when coalesce(btrim(p_query), '') <> ''
          then ts_rank_cd(
            c.search_vector,
            websearch_to_tsquery('simple'::regconfig, p_query)
          )
        else 0
      end
    )::real as similarity
  from public.knowledge_chunks c
  join allowed_documents d on d.id = c.document_id
  where (
      p_embedding is not null
      and c.embedding is not null
      and c.embedding_model = p_embedding_model
    )
    or coalesce(btrim(p_query), '') <> ''
  order by similarity desc, c.chunk_index asc
  limit least(greatest(coalesce(p_limit, 6), 1), 20);
$$;

revoke all on function public.match_public_employee_knowledge(
  uuid, vector, text, text, integer
) from public;
grant execute on function public.match_public_employee_knowledge(
  uuid, vector, text, text, integer
) to service_role;

-- ---------------------------------------------------------------------------
-- Service retrieval for the authenticated internal playground. The route has
-- already verified the caller's membership before the Brain runs; this
-- function is never executable by a browser role.
-- ---------------------------------------------------------------------------
create or replace function public.match_employee_knowledge_service(
  p_employee_id uuid,
  p_embedding vector(1536),
  p_embedding_model text,
  p_query text,
  p_limit integer default 6
)
returns table (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  content text,
  similarity real
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with employee as (
    select e.id, e.organization_id, e.knowledge_access
    from public.ai_employees e
    where e.id = p_employee_id
  ),
  allowed_documents as (
    select d.id, d.title
    from public.knowledge_documents d
    join employee e on e.organization_id = d.organization_id
    where d.status = 'ready'
      and (
        e.knowledge_access = 'all'
        or (
          e.knowledge_access = 'selected'
          and exists (
            select 1
            from public.employee_knowledge_scopes s
            where s.employee_id = e.id
              and s.document_id = d.id
          )
        )
      )
  )
  select
    c.id,
    c.document_id,
    d.title,
    c.content,
    (
      case
        when p_embedding is not null and c.embedding is not null
          then 1 - (c.embedding <=> p_embedding)
        else 0
      end
      + case
        when coalesce(btrim(p_query), '') <> ''
          then ts_rank_cd(
            c.search_vector,
            websearch_to_tsquery('simple'::regconfig, p_query)
          )
        else 0
      end
    )::real as similarity
  from public.knowledge_chunks c
  join allowed_documents d on d.id = c.document_id
  where (
      p_embedding is not null
      and c.embedding is not null
      and c.embedding_model = p_embedding_model
    )
    or coalesce(btrim(p_query), '') <> ''
  order by similarity desc, c.chunk_index asc
  limit least(greatest(coalesce(p_limit, 6), 1), 20);
$$;

revoke all on function public.match_employee_knowledge_service(
  uuid, vector, text, text, integer
) from public;
grant execute on function public.match_employee_knowledge_service(
  uuid, vector, text, text, integer
) to service_role;
