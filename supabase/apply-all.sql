-- AI Employee OS — complete schema, one paste.
-- Generated from supabase/migrations/*.sql in filename order. Do not edit here;
-- edit the timestamped migration and regenerate instead.
--
-- How to use: Supabase Dashboard -> SQL Editor -> New query -> paste all of this
-- -> Run. The whole file is one transaction: if any statement fails, nothing is
-- applied, so fix the cause and run the entire file again from scratch.
-- pgvector is installed by the knowledge section below; no dashboard toggle needed.

begin;

-- ============================================================
-- 20261023120000_foundation.sql
-- ============================================================

-- AI Employee OS — Phase 1 foundation
-- Organizations, memberships, tenant isolation, RLS and the only two
-- SECURITY DEFINER entry points available to clients.
--
-- Apply once to a Supabase project (SQL editor or `supabase db push`).
-- Safe to review before running; no remote changes are made by this repository.

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
create type public.org_role as enum ('owner', 'admin', 'member');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organizations_name_length
    check (char_length(btrim(name)) between 2 and 80),
  constraint organizations_slug_format
    check (
      char_length(slug) between 2 and 60
      and slug ~ '^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$'
    ),
  constraint organizations_slug_unique unique (slug)
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.org_role not null default 'member',
  created_at timestamptz not null default now(),
  constraint memberships_org_user_unique unique (organization_id, user_id)
);

create index memberships_user_id_idx on public.memberships (user_id);
create index memberships_organization_id_idx on public.memberships (organization_id);

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger organizations_set_updated_at
before update on public.organizations
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Authorization helpers
-- SECURITY DEFINER so RLS policies can read memberships without recursive
-- policy evaluation. They only ever answer for auth.uid().
-- ---------------------------------------------------------------------------
create or replace function public.is_org_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = p_org
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.has_org_role(
  p_org uuid,
  p_roles public.org_role[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = p_org
      and m.user_id = auth.uid()
      and m.role = any (p_roles)
  );
$$;

revoke all on function public.is_org_member(uuid) from public;
revoke all on function public.has_org_role(uuid, public.org_role[]) from public;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.has_org_role(uuid, public.org_role[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;

-- Members may read their own organizations. There is deliberately no client
-- INSERT or DELETE policy: creation goes through create_organization() and
-- organization deletion is a later, retention-aware phase.
create policy organizations_select_members
on public.organizations
for select
to authenticated
using (public.is_org_member(id));

create policy organizations_update_managers
on public.organizations
for update
to authenticated
using (public.has_org_role(id, array['owner', 'admin']::public.org_role[]))
with check (public.has_org_role(id, array['owner', 'admin']::public.org_role[]));

create policy memberships_select_org_members
on public.memberships
for select
to authenticated
using (public.is_org_member(organization_id));

-- ---------------------------------------------------------------------------
-- Explicit grants (Supabase adds broad defaults; narrow them)
-- ---------------------------------------------------------------------------
revoke all on table public.organizations from anon, authenticated;
revoke all on table public.memberships from anon, authenticated;

grant select on table public.organizations to authenticated;
-- Column-level update: ids, ownership, slug and timestamps are not
-- client-writable in Phase 1.
grant update (name) on table public.organizations to authenticated;

grant select on table public.memberships to authenticated;

-- ---------------------------------------------------------------------------
-- Tenant entry point: create an organization and its owner membership
-- atomically. The caller can never choose created_by or the member list.
-- ---------------------------------------------------------------------------
create or replace function public.create_organization(p_name text, p_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org uuid;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  if p_name is null or char_length(btrim(p_name)) < 2
     or char_length(btrim(p_name)) > 80 then
    raise exception 'invalid organization name' using errcode = '22023';
  end if;

  if p_slug is null
     or char_length(p_slug) not between 2 and 60
     or p_slug !~ '^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$' then
    raise exception 'invalid organization slug' using errcode = '22023';
  end if;

  insert into public.organizations (name, slug, created_by)
  values (btrim(p_name), p_slug, v_user)
  returning id into v_org;

  insert into public.memberships (organization_id, user_id, role)
  values (v_org, v_user, 'owner');

  return v_org;
end;
$$;

revoke all on function public.create_organization(text, text) from public;
grant execute on function public.create_organization(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Member directory for one organization. Returns no rows unless the caller is
-- a member, so a guessed organization id reveals nothing.
-- ---------------------------------------------------------------------------
create or replace function public.list_org_members(p_org uuid)
returns table (
  user_id uuid,
  email text,
  role public.org_role,
  joined_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, coalesce(u.email::text, ''), m.role, m.created_at
  from public.memberships m
  join auth.users u on u.id = m.user_id
  where m.organization_id = p_org
    and public.is_org_member(p_org)
  order by m.created_at asc;
$$;

revoke all on function public.list_org_members(uuid) from public;
grant execute on function public.list_org_members(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Operational probe for /api/health. Proves a database round trip without
-- exposing rows; callable by anon because it returns no tenant data.
-- ---------------------------------------------------------------------------
create or replace function public.health_check()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select true;
$$;

revoke all on function public.health_check() from public;
grant execute on function public.health_check() to anon, authenticated;


-- ============================================================
-- 20261023140000_employees.sql
-- ============================================================

-- AI Employee OS — Phase 2: AI employee management
-- Identity, persona, goals, languages, lifecycle, knowledge access and the
-- tool allowlist. Public ids are separate from internal ids so a customer
-- surface can never confer organization authority.

create type public.employee_status as enum ('draft', 'active', 'paused', 'archived');
create type public.knowledge_access_mode as enum ('all', 'selected', 'none');

-- Short helper so every later phase uses one definition of "manager".
create or replace function public.is_org_admin(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_org_role(
    p_org,
    array['owner', 'admin']::public.org_role[]
  );
$$;

revoke all on function public.is_org_admin(uuid) from public;
grant execute on function public.is_org_admin(uuid) to authenticated;

create table public.ai_employees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  -- The only identifier exposed to customers and widget embeds.
  public_id uuid not null default gen_random_uuid(),
  name text not null,
  role_title text not null,
  persona text not null,
  tone text not null default 'warm, concise and professional',
  languages text[] not null default array['en']::text[],
  goals text[] not null default '{}'::text[],
  status public.employee_status not null default 'draft',
  knowledge_access public.knowledge_access_mode not null default 'all',
  -- Names from the reviewed tool registry only. The registry is the
  -- authority; this column is the employee-level allowlist.
  allowed_tools text[] not null default array['request_human_handoff']::text[],
  greeting text not null default 'Hi — how can I help today?',
  escalation_message text not null
    default 'I''ll pass this to a teammate who can help.',
  widget_enabled boolean not null default false,
  allowed_origins text[] not null default '{}'::text[],
  created_by uuid not null default auth.uid()
    references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint ai_employees_public_id_unique unique (public_id),
  constraint ai_employees_id_org_unique unique (id, organization_id),
  constraint ai_employees_name_length
    check (char_length(btrim(name)) between 2 and 80),
  constraint ai_employees_role_length
    check (char_length(btrim(role_title)) between 2 and 80),
  constraint ai_employees_persona_length
    check (char_length(btrim(persona)) between 10 and 8000),
  constraint ai_employees_tone_length
    check (char_length(btrim(tone)) between 2 and 80),
  constraint ai_employees_languages_size
    check (cardinality(languages) between 1 and 8),
  constraint ai_employees_goals_size
    check (cardinality(goals) <= 10),
  constraint ai_employees_tools_size
    check (cardinality(allowed_tools) <= 20),
  constraint ai_employees_origins_size
    check (cardinality(allowed_origins) <= 20),
  constraint ai_employees_greeting_length
    check (char_length(greeting) <= 400),
  constraint ai_employees_escalation_length
    check (char_length(escalation_message) between 2 and 400)
);

create index ai_employees_org_status_idx
  on public.ai_employees (organization_id, status, created_at desc);

create trigger ai_employees_set_updated_at
before update on public.ai_employees
for each row execute function public.set_updated_at();

-- Archived employees are terminal: no edits, no reactivation. Deletion stays
-- available to managers so an archived record can be removed deliberately.
create or replace function public.enforce_employee_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'archived' then
    raise exception 'archived employees cannot be modified'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger ai_employees_lifecycle_guard
before update on public.ai_employees
for each row execute function public.enforce_employee_lifecycle();

alter table public.ai_employees enable row level security;

create policy ai_employees_select_members
on public.ai_employees
for select
to authenticated
using (public.is_org_member(organization_id));

create policy ai_employees_insert_managers
on public.ai_employees
for insert
to authenticated
with check (
  public.is_org_admin(organization_id)
  and created_by = auth.uid()
);

create policy ai_employees_update_managers
on public.ai_employees
for update
to authenticated
using (public.is_org_admin(organization_id))
with check (public.is_org_admin(organization_id));

create policy ai_employees_delete_managers
on public.ai_employees
for delete
to authenticated
using (public.is_org_admin(organization_id));

revoke all on table public.ai_employees from anon, authenticated;

grant select on table public.ai_employees to authenticated;

-- Tenant, public id, provenance and timestamps are not client-writable.
grant insert (
  organization_id,
  name,
  role_title,
  persona,
  tone,
  languages,
  goals,
  status,
  knowledge_access,
  allowed_tools,
  greeting,
  escalation_message,
  widget_enabled,
  allowed_origins
) on table public.ai_employees to authenticated;

grant update (
  name,
  role_title,
  persona,
  tone,
  languages,
  goals,
  status,
  knowledge_access,
  allowed_tools,
  greeting,
  escalation_message,
  widget_enabled,
  allowed_origins
) on table public.ai_employees to authenticated;

grant delete on table public.ai_employees to authenticated;

-- The service role performs Brain reads/writes for public chats. RLS bypass
-- does not grant table privileges, so they are explicit and minimal.
grant select, insert, update, delete on table public.ai_employees to service_role;


-- ============================================================
-- 20261023150000_knowledge.sql
-- ============================================================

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


-- ============================================================
-- 20261023160000_brain.sql
-- ============================================================

-- AI Employee OS — Phase 4: one Brain, durable actions, audit
--
-- All channels share these tables. Conversation transcripts are append-only
-- from the application's point of view (no client write grants). Action
-- execution follows the safe lifecycle and RFC-BRAIN-001:
--   proposed -> confirmed -> executing -> executed | failed | uncertain
-- Single-use confirmation, leases, fencing and terminal-state guards live in
-- the database, not only in application code.

create type public.conversation_channel as enum ('web', 'internal');
create type public.message_role as enum ('user', 'assistant', 'system', 'tool');
create type public.brain_action_status as enum (
  'proposed',
  'confirmed',
  'executing',
  'executed',
  'failed',
  'uncertain',
  'cancelled',
  'expired'
);
create type public.audit_actor_type as enum ('user', 'system', 'customer', 'provider');

-- ---------------------------------------------------------------------------
-- Anonymous customer sessions. Only the server-side service client reads or
-- writes these rows; the browser holds an opaque token whose hash is stored.
-- ---------------------------------------------------------------------------
create table public.employee_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  employee_id uuid not null,
  token_hash text not null,
  origin text,
  ip_hash text,
  status text not null default 'active',
  message_count integer not null default 0,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',

  constraint employee_sessions_employee_fk
    foreign key (employee_id, organization_id)
    references public.ai_employees (id, organization_id)
    on delete cascade,
  constraint employee_sessions_token_unique unique (token_hash),
  constraint employee_sessions_id_employee_org_unique
    unique (id, employee_id, organization_id),
  constraint employee_sessions_status check (status in ('active', 'closed')),
  constraint employee_sessions_token_hash_length
    check (char_length(token_hash) = 64),
  constraint employee_sessions_message_count
    check (message_count between 0 and 100000),
  constraint employee_sessions_expiry check (expires_at > created_at)
);

create index employee_sessions_employee_idx
  on public.employee_sessions (employee_id, created_at desc);

alter table public.employee_sessions enable row level security;
revoke all on table public.employee_sessions from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Conversations and messages
-- ---------------------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  employee_id uuid not null,
  session_id uuid,
  channel public.conversation_channel not null,
  status text not null default 'open',
  started_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),

  constraint conversations_employee_fk
    foreign key (employee_id, organization_id)
    references public.ai_employees (id, organization_id)
    on delete cascade,
  constraint conversations_session_fk
    foreign key (session_id, employee_id, organization_id)
    references public.employee_sessions (id, employee_id, organization_id)
    on delete cascade,
  constraint conversations_id_org_unique unique (id, organization_id),
  constraint conversations_id_employee_org_unique
    unique (id, employee_id, organization_id),
  constraint conversations_session_unique unique (session_id),
  constraint conversations_status check (status in ('open', 'handoff', 'closed')),
  constraint conversations_channel_session check (
    (channel = 'web' and session_id is not null)
    or (channel = 'internal' and session_id is null)
  )
);

create index conversations_org_recent_idx
  on public.conversations (organization_id, last_message_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  conversation_id uuid not null,
  role public.message_role not null,
  content text not null,
  citations jsonb not null default '[]'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),

  constraint messages_conversation_fk
    foreign key (conversation_id, organization_id)
    references public.conversations (id, organization_id)
    on delete cascade,
  constraint messages_content_length
    check (char_length(content) between 1 and 12000),
  constraint messages_citations_array
    check (jsonb_typeof(citations) = 'array'),
  constraint messages_metadata_object
    check (jsonb_typeof(metadata) = 'object')
);

create index messages_conversation_idx
  on public.messages (conversation_id, created_at asc);

-- ---------------------------------------------------------------------------
-- Durable actions (RFC-BRAIN-001)
-- ---------------------------------------------------------------------------
create table public.brain_actions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  employee_id uuid not null,
  conversation_id uuid not null,
  tool_name text not null,
  arguments jsonb not null,
  status public.brain_action_status not null default 'proposed',
  confirmation_token_hash text,
  confirmation_expires_at timestamptz,
  confirmed_at timestamptz,
  lease_owner uuid,
  lease_expires_at timestamptz,
  fencing_token integer not null default 0,
  execution_result jsonb,
  error text,
  idempotency_key uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint brain_actions_conversation_fk
    foreign key (conversation_id, employee_id, organization_id)
    references public.conversations (id, employee_id, organization_id)
    on delete cascade,
  constraint brain_actions_idempotency_unique unique (idempotency_key),
  constraint brain_actions_tool_name_length
    check (char_length(tool_name) between 2 and 80),
  constraint brain_actions_arguments_object
    check (jsonb_typeof(arguments) = 'object'),
  constraint brain_actions_proposed_has_token
    check (status <> 'proposed' or confirmation_token_hash is not null),
  constraint brain_actions_confirmation_pair
    check (
      (confirmation_token_hash is null) = (confirmation_expires_at is null)
    ),
  constraint brain_actions_executing_has_lease
    check (status <> 'executing' or lease_expires_at is not null),
  constraint brain_actions_executed_has_result
    check (status <> 'executed' or execution_result is not null),
  constraint brain_actions_failed_has_error
    check (
      status <> 'failed'
      or (error is not null and btrim(error) <> '')
    ),
  constraint brain_actions_fencing_nonnegative check (fencing_token >= 0)
);

create index brain_actions_conversation_idx
  on public.brain_actions (conversation_id, created_at desc);

create index brain_actions_status_idx
  on public.brain_actions (organization_id, status, created_at desc);

create trigger brain_actions_set_updated_at
before update on public.brain_actions
for each row execute function public.set_updated_at();

create or replace function public.enforce_brain_action_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> old.status then
    if not (
      (old.status = 'proposed'
        and new.status in ('confirmed', 'executing', 'cancelled', 'expired'))
      or (old.status = 'confirmed'
        and new.status in ('executing', 'cancelled'))
      or (old.status = 'executing'
        and new.status in ('executed', 'failed', 'uncertain'))
    ) then
      raise exception 'invalid brain action transition: % -> %',
        old.status, new.status
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger brain_actions_transition_guard
before update on public.brain_actions
for each row execute function public.enforce_brain_action_transition();

-- ---------------------------------------------------------------------------
-- Verified internal side effects. A handoff row is the authoritative record
-- the Brain reconciles against; no external provider is involved.
-- ---------------------------------------------------------------------------
create table public.handoffs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  employee_id uuid not null,
  conversation_id uuid not null,
  reason text not null,
  contact text,
  status text not null default 'requested',
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),

  constraint handoffs_conversation_fk
    foreign key (conversation_id, employee_id, organization_id)
    references public.conversations (id, employee_id, organization_id)
    on delete cascade,
  constraint handoffs_idempotency_unique unique (idempotency_key),
  constraint handoffs_reason_length
    check (char_length(btrim(reason)) between 5 and 500),
  constraint handoffs_contact_length
    check (contact is null or char_length(btrim(contact)) between 3 and 200),
  constraint handoffs_status check (status in ('requested', 'acknowledged', 'closed'))
);

create index handoffs_org_created_idx
  on public.handoffs (organization_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Append-only audit trail. Metadata must never contain raw message content.
-- ---------------------------------------------------------------------------
create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete restrict,
  actor_type public.audit_actor_type not null,
  actor_id text,
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),

  constraint audit_events_action_length
    check (char_length(action) between 3 and 80),
  constraint audit_events_metadata_object
    check (jsonb_typeof(metadata) = 'object'),
  constraint audit_events_metadata_size
    check (pg_column_size(metadata) <= 8192)
);

create index audit_events_org_created_idx
  on public.audit_events (organization_id, created_at desc);

create or replace function public.prevent_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit events are append-only' using errcode = '23514';
end;
$$;

create trigger audit_events_append_only
before update or delete on public.audit_events
for each row execute function public.prevent_audit_mutation();

-- ---------------------------------------------------------------------------
-- RLS and grants
-- ---------------------------------------------------------------------------
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.brain_actions enable row level security;
alter table public.handoffs enable row level security;
alter table public.audit_events enable row level security;

create policy conversations_select_members
on public.conversations
for select
to authenticated
using (public.is_org_member(organization_id));

create policy messages_select_members
on public.messages
for select
to authenticated
using (public.is_org_member(organization_id));

create policy brain_actions_select_members
on public.brain_actions
for select
to authenticated
using (public.is_org_member(organization_id));

create policy handoffs_select_members
on public.handoffs
for select
to authenticated
using (public.is_org_member(organization_id));

create policy audit_events_select_managers
on public.audit_events
for select
to authenticated
using (public.is_org_admin(organization_id));

revoke all on table public.conversations from anon, authenticated;
revoke all on table public.messages from anon, authenticated;
revoke all on table public.brain_actions from anon, authenticated;
revoke all on table public.handoffs from anon, authenticated;
revoke all on table public.audit_events from anon, authenticated;

grant select on table public.conversations to authenticated;
grant select on table public.messages to authenticated;
grant select on table public.brain_actions to authenticated;
grant select on table public.handoffs to authenticated;
grant select on table public.audit_events to authenticated;

-- Service role: explicit least-privilege grants. Action state changes still
-- go through the RFC RPCs; direct UPDATE is not granted on brain_actions.
grant select, insert, update, delete on table public.employee_sessions to service_role;
grant select, insert, update, delete on table public.conversations to service_role;
grant select, insert on table public.messages to service_role;
grant select, insert on table public.brain_actions to service_role;
grant select, insert on table public.handoffs to service_role;
grant select, insert on table public.audit_events to service_role;

-- ---------------------------------------------------------------------------
-- RFC-BRAIN-001 RPCs. These run with definer rights and are executable only by
-- the server-side service role. The application authorizes the caller before
-- invoking them; the database enforces the state machine itself.
-- ---------------------------------------------------------------------------
create or replace function public.claim_brain_action(
  p_action_id uuid,
  p_lease_owner uuid,
  p_lease_seconds integer default 30
)
returns setof public.brain_actions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action public.brain_actions;
begin
  if p_action_id is null or p_lease_owner is null then
    return;
  end if;

  update public.brain_actions
  set status = 'executing',
      lease_owner = p_lease_owner,
      lease_expires_at = now() + make_interval(
        secs => least(greatest(coalesce(p_lease_seconds, 30), 5), 300)
      ),
      fencing_token = fencing_token + 1
  where id = p_action_id
    and status = 'confirmed'
    and (lease_expires_at is null or lease_expires_at < now())
  returning * into v_action;

  if v_action.id is not null then
    return next v_action;
  end if;
end;
$$;

-- Atomically consumes the single-use confirmation and takes the lease. A
-- second call with the same token finds no proposed row and returns null.
create or replace function public.confirm_and_claim_brain_action(
  p_action_id uuid,
  p_token_hash text,
  p_lease_owner uuid,
  p_lease_seconds integer default 30
)
returns setof public.brain_actions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action public.brain_actions;
begin
  if p_action_id is null
     or p_lease_owner is null
     or p_token_hash is null
     or char_length(p_token_hash) <> 64 then
    return;
  end if;

  update public.brain_actions
  set status = 'executing',
      confirmed_at = now(),
      lease_owner = p_lease_owner,
      lease_expires_at = now() + make_interval(
        secs => least(greatest(coalesce(p_lease_seconds, 30), 5), 300)
      ),
      fencing_token = fencing_token + 1
  where id = p_action_id
    and status = 'proposed'
    and confirmation_token_hash = p_token_hash
    and confirmation_expires_at > now()
  returning * into v_action;

  if v_action.id is not null then
    return next v_action;
  end if;
end;
$$;

create or replace function public.complete_brain_action(
  p_action_id uuid,
  p_lease_owner uuid,
  p_fencing_token integer,
  p_result jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_result is null then
    raise exception 'execution result is required' using errcode = '22023';
  end if;

  update public.brain_actions
  set status = 'executed',
      execution_result = p_result,
      error = null,
      lease_owner = null,
      lease_expires_at = null
  where id = p_action_id
    and status = 'executing'
    and lease_owner = p_lease_owner
    and fencing_token = p_fencing_token
    and lease_expires_at > now();

  return found;
end;
$$;

create or replace function public.fail_brain_action(
  p_action_id uuid,
  p_lease_owner uuid,
  p_fencing_token integer,
  p_error text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_error is null or btrim(p_error) = '' then
    raise exception 'failure reason is required' using errcode = '22023';
  end if;

  update public.brain_actions
  set status = 'failed',
      error = left(btrim(p_error), 500),
      lease_owner = null,
      lease_expires_at = null
  where id = p_action_id
    and status = 'executing'
    and lease_owner = p_lease_owner
    and fencing_token = p_fencing_token
    and lease_expires_at > now();

  return found;
end;
$$;

-- A timeout is not proof of failure. The action stays visibly uncertain and is
-- never retried automatically.
create or replace function public.mark_brain_action_uncertain(
  p_action_id uuid,
  p_lease_owner uuid,
  p_fencing_token integer,
  p_reason text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.brain_actions
  set status = 'uncertain',
      error = left(coalesce(nullif(btrim(p_reason), ''), 'outcome unknown'), 500),
      lease_owner = null,
      lease_expires_at = null
  where id = p_action_id
    and status = 'executing'
    and lease_owner = p_lease_owner
    and fencing_token = p_fencing_token
    and lease_expires_at > now();

  return found;
end;
$$;

revoke all on function public.claim_brain_action(uuid, uuid, integer) from public;
revoke all on function public.confirm_and_claim_brain_action(uuid, text, uuid, integer) from public;
revoke all on function public.complete_brain_action(uuid, uuid, integer, jsonb) from public;
revoke all on function public.fail_brain_action(uuid, uuid, integer, text) from public;
revoke all on function public.mark_brain_action_uncertain(uuid, uuid, integer, text) from public;

grant execute on function public.claim_brain_action(uuid, uuid, integer) to service_role;
grant execute on function public.confirm_and_claim_brain_action(uuid, text, uuid, integer) to service_role;
grant execute on function public.complete_brain_action(uuid, uuid, integer, jsonb) to service_role;
grant execute on function public.fail_brain_action(uuid, uuid, integer, text) to service_role;
grant execute on function public.mark_brain_action_uncertain(uuid, uuid, integer, text) to service_role;


-- ============================================================
-- 20261023170000_public_chat.sql
-- ============================================================

-- AI Employee OS — Phase 5/6: public chat abuse controls
--
-- Rate limits are database-backed because serverless instances cannot share
-- in-memory counters. Buckets contain hashed session/ip references, never raw
-- addresses. Only the service role may consume or prune them.

create table public.rate_limit_windows (
  bucket text primary key,
  window_started_at timestamptz not null default now(),
  hits integer not null default 0,
  updated_at timestamptz not null default now(),

  constraint rate_limit_windows_bucket_length
    check (char_length(bucket) between 3 and 200),
  constraint rate_limit_windows_hits_nonnegative check (hits >= 0)
);

create index rate_limit_windows_updated_idx
  on public.rate_limit_windows (updated_at);

alter table public.rate_limit_windows enable row level security;
revoke all on table public.rate_limit_windows from anon, authenticated;

-- Atomic read-modify-write. A rolling fixed window is intentional: it is
-- predictable under concurrency and cannot be bypassed by parallel requests
-- within one instance.
create or replace function public.consume_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits integer;
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 10000);
  v_window integer := least(greatest(coalesce(p_window_seconds, 60), 1), 86400);
begin
  if p_bucket is null or char_length(btrim(p_bucket)) < 3 then
    raise exception 'rate limit bucket is required' using errcode = '22023';
  end if;

  insert into public.rate_limit_windows (bucket, window_started_at, hits, updated_at)
  values (p_bucket, now(), 1, now())
  on conflict (bucket) do update
  set hits = case
        when public.rate_limit_windows.window_started_at
          < now() - make_interval(secs => v_window)
          then 1
        else public.rate_limit_windows.hits + 1
      end,
      window_started_at = case
        when public.rate_limit_windows.window_started_at
          < now() - make_interval(secs => v_window)
          then now()
        else public.rate_limit_windows.window_started_at
      end,
      updated_at = now()
  returning hits into v_hits;

  return v_hits <= v_limit;
end;
$$;

create or replace function public.prune_rate_limit_windows()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.rate_limit_windows
  where updated_at < now() - interval '2 days';

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public;
revoke all on function public.prune_rate_limit_windows() from public;

grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
grant execute on function public.prune_rate_limit_windows() to service_role;


-- ============================================================
-- 20261123140000_follow_up_inbox.sql
-- ============================================================

-- Preserve existing requests and allow workspace managers to triage them.
alter table public.handoffs
  add column assigned_to uuid,
  add column updated_at timestamptz not null default now(),
  add constraint handoffs_assignee_membership_fk
    foreign key (organization_id, assigned_to)
    references public.memberships (organization_id, user_id)
    on delete set null (assigned_to);

create trigger handoffs_set_updated_at
before update on public.handoffs
for each row execute function public.set_updated_at();

create policy handoffs_update_managers
on public.handoffs
for update
to authenticated
using (public.is_org_admin(organization_id))
with check (public.is_org_admin(organization_id));

grant update (assigned_to, status) on public.handoffs to authenticated;

-- 20261125090000_phone_calls.sql
-- Persist carrier call summaries independently of private browser rehearsals.
create table public.phone_calls (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  employee_id uuid not null,
  carrier text not null check (length(carrier) between 1 and 64),
  carrier_call_id text not null check (length(carrier_call_id) between 1 and 128),
  direction text not null check (direction in ('inbound', 'outbound')),
  status text not null check (status in ('ringing', 'answered', 'completed', 'busy', 'failed', 'no_answer')),
  occurred_at timestamptz not null,
  duration_seconds integer check (duration_seconds >= 0),
  foreign key (employee_id, organization_id) references public.ai_employees(id, organization_id) on delete cascade,
  unique (organization_id, carrier, carrier_call_id)
);
create index phone_calls_org_recent_idx on public.phone_calls(organization_id, occurred_at desc, id);
alter table public.phone_calls enable row level security;
revoke all on public.phone_calls from public, anon, authenticated;
grant select on public.phone_calls to authenticated;
create policy phone_calls_workspace_read on public.phone_calls
for select to authenticated using (public.is_org_member(organization_id));

-- The carrier adapter authenticates callbacks before invoking this function.
create function public.record_phone_call_event(
  p_organization_id uuid, p_employee_id uuid, p_carrier text, p_carrier_call_id text,
  p_direction text, p_status text, p_occurred_at timestamptz, p_duration_seconds integer
) returns void language sql security definer set search_path = '' as $$
  insert into public.phone_calls as saved
    (organization_id, employee_id, carrier, carrier_call_id, direction, status, occurred_at, duration_seconds)
  values (p_organization_id, p_employee_id, p_carrier, p_carrier_call_id, p_direction, p_status, p_occurred_at, p_duration_seconds)
  on conflict (organization_id, carrier, carrier_call_id) do update
    set status = excluded.status, occurred_at = excluded.occurred_at,
        duration_seconds = coalesce(excluded.duration_seconds, saved.duration_seconds)
    where saved.employee_id = excluded.employee_id and saved.direction = excluded.direction
      and excluded.occurred_at >= saved.occurred_at
      and (saved.status = excluded.status or saved.status = 'ringing'
        or (saved.status = 'answered' and excluded.status in ('completed','failed')));
$$;
revoke all on function public.record_phone_call_event(uuid,uuid,text,text,text,text,timestamptz,integer) from public, anon, authenticated;
grant execute on function public.record_phone_call_event(uuid,uuid,text,text,text,text,timestamptz,integer) to service_role;

commit;
