-- AI Employee OS — complete schema for an empty database.
-- Generated from supabase/migrations/*.sql in filename order.
-- Regenerate with node scripts/generate-supabase-bundle.mjs.
-- Existing databases should apply only their pending migrations.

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

-- ============================================================
-- 20261125090000_phone_calls.sql
-- ============================================================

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

-- ============================================================
-- 20261125100000_phone_leg_outcomes.sql
-- ============================================================

-- A carrier can report that a leg ended without reporting its disposition.
alter table public.phone_calls drop constraint phone_calls_status_check;
alter table public.phone_calls add constraint phone_calls_status_check
  check (status in ('ringing','answered','completed','busy','failed','no_answer','ended'));

create or replace function public.record_phone_call_event(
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
        or (saved.status = 'ended' and excluded.status in ('completed','failed','busy','no_answer'))
        or (saved.status = 'answered' and excluded.status in ('completed','failed','ended')));
$$;

-- ============================================================
-- 20261125110000_phone_conversations.sql
-- ============================================================

alter type public.conversation_channel add value 'phone';
alter table public.conversations drop constraint conversations_channel_session;
alter table public.conversations add constraint conversations_channel_session check (
  (channel = 'web' and session_id is not null)
  or (channel::text in ('internal','phone') and session_id is null)
);

alter table public.phone_calls
  add column conversation_id uuid unique,
  add constraint phone_calls_conversation_fk foreign key (conversation_id, employee_id, organization_id)
    references public.conversations (id, employee_id, organization_id);

-- Only the speech bridge needs the replay cursor. Customer audio is never stored.
create table public.phone_turn_cursors (
  call_id uuid primary key references public.phone_calls(id) on delete cascade,
  turn integer not null,
  text_digest text not null,
  reply text
);
alter table public.phone_turn_cursors enable row level security;
revoke all on public.phone_turn_cursors from public, authenticated, anon;

create function public.begin_inbound_phone_turn(
  p_organization uuid, p_employee uuid, p_leg text, p_turn integer, p_digest text, p_greeting text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  leg public.phone_calls;
  cursor_row public.phone_turn_cursors;
begin
  select * into leg from public.phone_calls
  where organization_id=p_organization and employee_id=p_employee and carrier='exotel-leg'
    and carrier_call_id=p_leg and direction='inbound'
  for update;
  if not found or leg.status <> 'answered' or not exists (
    select 1 from public.ai_employees where id=p_employee and organization_id=p_organization and status='active'
  ) then return jsonb_build_object('kind','unavailable'); end if;

  if leg.conversation_id is null then
    if p_turn <> 0 then return jsonb_build_object('kind','conflict'); end if;
    insert into public.conversations (organization_id, employee_id, channel)
      values (p_organization,p_employee,'phone') returning id into leg.conversation_id;
    insert into public.messages (organization_id,conversation_id,role,content)
      values (p_organization,leg.conversation_id,'assistant',p_greeting);
    update public.phone_calls set conversation_id=leg.conversation_id where id=leg.id;
    insert into public.phone_turn_cursors values (leg.id,0,p_digest,p_greeting);
    return jsonb_build_object('kind','reply','text',p_greeting);
  end if;

  select * into strict cursor_row from public.phone_turn_cursors where call_id=leg.id;
  if cursor_row.turn=p_turn and cursor_row.text_digest=p_digest and cursor_row.reply is not null then
    return jsonb_build_object('kind','reply','text',cursor_row.reply);
  end if;
  if cursor_row.reply is null or p_turn <> cursor_row.turn+1 then
    return jsonb_build_object('kind','conflict');
  end if;
  update public.phone_turn_cursors set turn=p_turn,text_digest=p_digest,reply=null where call_id=leg.id;
  return jsonb_build_object('kind','generate','conversationId',leg.conversation_id);
end;
$$;

create function public.finish_inbound_phone_turn(p_conversation uuid,p_turn integer,p_reply text)
returns boolean language sql security definer set search_path = '' as $$
  with finished as (
    update public.phone_turn_cursors c set reply=p_reply from public.phone_calls p
      where p.conversation_id=p_conversation and c.call_id=p.id and c.turn=p_turn and c.reply is null
      returning p.status
  ) select exists(select 1 from finished where status='answered');
$$;

revoke all on function public.begin_inbound_phone_turn(uuid,uuid,text,integer,text,text),
  public.finish_inbound_phone_turn(uuid,integer,text) from public, anon, authenticated;
grant execute on function public.begin_inbound_phone_turn(uuid,uuid,text,integer,text,text),
  public.finish_inbound_phone_turn(uuid,integer,text) to service_role;

create function public.close_phone_conversation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations set status='closed'
    where id=new.conversation_id and organization_id=new.organization_id and channel::text='phone';
  return new;
end;
$$;
revoke all on function public.close_phone_conversation() from public, authenticated, anon;
create trigger close_phone_conversation after update of status on public.phone_calls
  for each row when (new.conversation_id is not null and old.status='answered' and new.status <> 'answered')
  execute function public.close_phone_conversation();

-- ============================================================
-- 20261125120000_inbound_audio_start.sql
-- ============================================================

alter table public.phone_calls add column audio_start_state text
  check (audio_start_state in ('starting','requested','rejected','unconfirmed'));

-- The carrier may repeat an answered notification. Reserve the only send before
-- contacting it, even if the response is subsequently lost.
create function public.transition_inbound_audio(p_org uuid, p_employee uuid, p_leg text, p_state text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_state not in ('starting','requested','rejected','unconfirmed') or p_state is null then
    raise exception 'Invalid audio dispatch state';
  end if;
  update public.phone_calls c set audio_start_state=p_state
    where organization_id=p_org and employee_id=p_employee and carrier='exotel-leg'
      and carrier_call_id=p_leg and direction='inbound'
      and ((p_state='starting' and audio_start_state is null and status='answered'
          and occurred_at between now()-interval '2 minutes' and now()+interval '30 seconds'
          and exists (select 1 from public.ai_employees e where e.id=p_employee
                        and e.organization_id=p_org and e.status='active'))
        or (p_state <> 'starting' and audio_start_state='starting'));
  return found;
end;
$$;
revoke all on function public.transition_inbound_audio(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.transition_inbound_audio(uuid,uuid,text,text) to service_role;

-- ============================================================
-- 20261126100000_outbound_callbacks.sql
-- ============================================================

create table public.phone_outbound_attempts (
  id uuid primary key,
  organization_id uuid not null,
  employee_id uuid not null,
  approved_by uuid not null,
  recipient_digest text not null check (length(recipient_digest)=64),
  state text not null default 'sending' check (state in ('sending','accepted','rejected','uncertain')),
  leg_id text,
  created_at timestamptz not null default now(),
  constraint phone_attempt_employee_fk foreign key (employee_id, organization_id)
    references public.ai_employees(id, organization_id),
  unique (organization_id,leg_id)
);
alter table public.phone_outbound_attempts enable row level security;
revoke all on public.phone_outbound_attempts from public, anon, authenticated, service_role;
grant select (id,organization_id,state,created_at) on public.phone_outbound_attempts to authenticated;
create policy phone_outbound_attempt_read on public.phone_outbound_attempts
  for select to authenticated using (public.is_org_member(organization_id));

create function public.reserve_outbound_phone(p_id uuid,p_org uuid,p_employee uuid,p_actor uuid,p_digest text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  insert into public.phone_outbound_attempts (id,organization_id,employee_id,approved_by,recipient_digest)
    select p_id,p_org,p_employee,p_actor,p_digest
    where exists (select 1 from public.ai_employees where id=p_employee and organization_id=p_org and status='active')
      and exists (select 1 from public.memberships where organization_id=p_org and user_id=p_actor and role in ('owner','admin'))
    on conflict (id) do nothing;
  return found;
end;
$$;

-- Carrier events may arrive before the dial response. Both can establish the
-- same binding, and a later transport failure cannot demote an accepted leg.
create function public.record_outbound_phone(
  p_id uuid,p_org uuid,p_employee uuid,p_digest text,p_state text,
  p_leg text default null,p_status text default null,p_at timestamptz default null
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_state='accepted' and p_leg is not null and p_at is not null and p_status is not null then
    update public.phone_outbound_attempts set state='accepted',leg_id=p_leg
      where id=p_id and organization_id=p_org and employee_id=p_employee and recipient_digest=p_digest
        and state in ('sending','uncertain','accepted') and (leg_id is null or leg_id=p_leg);
    if not found then return false; end if;
    perform public.record_phone_call_event(p_org,p_employee,'exotel-leg',p_leg,'outbound',p_status,p_at,null);
    if not exists (
      select 1 from public.phone_calls where organization_id=p_org and employee_id=p_employee
        and carrier='exotel-leg' and carrier_call_id=p_leg and direction='outbound'
    ) then raise exception 'Call leg binding mismatch'; end if;
    return true;
  end if;
  if p_state not in ('rejected','uncertain') then return false; end if;
  update public.phone_outbound_attempts set state=p_state
    where id=p_id and organization_id=p_org and employee_id=p_employee and recipient_digest=p_digest and state='sending';
  return found;
end;
$$;

alter table public.phone_turn_cursors add column end_call boolean not null default false;
alter table public.phone_calls add column hangup_requested boolean not null default false;

create function public.begin_phone_turn(
  p_organization uuid, p_employee uuid, p_leg text, p_turn integer, p_digest text, p_greeting text, p_direction text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  leg public.phone_calls;
  cursor_row public.phone_turn_cursors;
begin
  select * into leg from public.phone_calls
  where organization_id=p_organization and employee_id=p_employee and carrier='exotel-leg'
    and carrier_call_id=p_leg and direction=p_direction and p_direction in ('inbound','outbound')
  for update;
  if not found or leg.status <> 'answered' or not exists (
    select 1 from public.ai_employees where id=p_employee and organization_id=p_organization and status='active'
  ) then return jsonb_build_object('kind','unavailable'); end if;

  if leg.conversation_id is null then
    if p_turn <> 0 then return jsonb_build_object('kind','conflict'); end if;
    insert into public.conversations (organization_id, employee_id, channel)
      values (p_organization,p_employee,'phone') returning id into leg.conversation_id;
    insert into public.messages (organization_id,conversation_id,role,content)
      values (p_organization,leg.conversation_id,'assistant',p_greeting);
    update public.phone_calls set conversation_id=leg.conversation_id where id=leg.id;
    insert into public.phone_turn_cursors (call_id, turn, text_digest, reply) values (leg.id,0,p_digest,p_greeting);
    return jsonb_build_object('kind','reply','text',p_greeting);
  end if;

  select * into strict cursor_row from public.phone_turn_cursors where call_id=leg.id;
  if cursor_row.turn=p_turn and cursor_row.text_digest=p_digest and cursor_row.reply is not null then
    return jsonb_build_object('kind','reply','text',cursor_row.reply,'endCall',cursor_row.end_call);
  end if;
  if cursor_row.end_call or cursor_row.reply is null or p_turn <> cursor_row.turn+1 then
    return jsonb_build_object('kind','conflict');
  end if;
  update public.phone_turn_cursors set turn=p_turn,text_digest=p_digest,reply=null where call_id=leg.id;
  return jsonb_build_object('kind','generate','conversationId',leg.conversation_id);
end;
$$;

create function public.finish_phone_turn(p_conversation uuid,p_turn integer,p_reply text,p_end boolean)
returns boolean language sql security definer set search_path='' as $$
  with finished as (
    update public.phone_turn_cursors c set reply=p_reply,end_call=p_end from public.phone_calls p
      where p.conversation_id=p_conversation and c.call_id=p.id and c.turn=p_turn and c.reply is null
        and (not p_end or p.direction='outbound')
      returning p.status
  ) select exists(select 1 from finished where status='answered');
$$;

create function public.claim_phone_hangup(p_org uuid,p_employee uuid,p_leg text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update public.phone_calls p set hangup_requested=true
    where p.organization_id=p_org and p.employee_id=p_employee and p.carrier='exotel-leg'
      and p.carrier_call_id=p_leg and p.direction='outbound' and p.status='answered'
      and not p.hangup_requested and exists (select 1 from public.phone_turn_cursors c
                                            where c.call_id=p.id and c.end_call);
  return found;
end;
$$;

revoke all on function public.reserve_outbound_phone(uuid,uuid,uuid,uuid,text),
  public.record_outbound_phone(uuid,uuid,uuid,text,text,text,text,timestamptz),
  public.begin_phone_turn(uuid,uuid,text,integer,text,text,text),
  public.finish_phone_turn(uuid,integer,text,boolean),public.claim_phone_hangup(uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.reserve_outbound_phone(uuid,uuid,uuid,uuid,text),
  public.record_outbound_phone(uuid,uuid,uuid,text,text,text,text,timestamptz),
  public.begin_phone_turn(uuid,uuid,text,integer,text,text,text),
  public.finish_phone_turn(uuid,integer,text,boolean),public.claim_phone_hangup(uuid,uuid,text)
  to service_role;

create function public.transition_phone_audio(p_org uuid, p_employee uuid, p_leg text, p_state text, p_direction text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_state not in ('starting','requested','rejected','unconfirmed') or p_state is null then
    raise exception 'Invalid audio dispatch state';
  end if;
  update public.phone_calls c set audio_start_state=p_state
    where organization_id=p_org and employee_id=p_employee and carrier='exotel-leg'
      and carrier_call_id=p_leg and direction=p_direction and p_direction in ('inbound','outbound')
      and ((p_state='starting' and audio_start_state is null and status='answered'
          and occurred_at between now()-interval '2 minutes' and now()+interval '30 seconds'
          and exists (select 1 from public.ai_employees e where e.id=p_employee
                        and e.organization_id=p_org and e.status='active'))
        or (p_state <> 'starting' and audio_start_state='starting'));
  return found;
end;
$$;
revoke all on function public.transition_phone_audio(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.transition_phone_audio(uuid,uuid,text,text,text) to service_role;

-- ============================================================
-- 20261126110000_whatsapp_followups.sql
-- ============================================================

create table public.whatsapp_followups (
  handoff_id uuid primary key references public.handoffs(id),
  organization_id uuid not null references public.organizations(id),
  phone_number_id text not null,
  recipient_digest text not null check (length(recipient_digest)=64),
  approved_by uuid not null,
  state text not null default 'sending' check (state in ('sending','accepted','rejected','uncertain')),
  provider_message_id text,
  created_at timestamptz not null default now(),
  unique (phone_number_id, provider_message_id)
);

create index whatsapp_followups_recipient_idx
  on public.whatsapp_followups(organization_id,phone_number_id,recipient_digest);
alter table public.whatsapp_followups enable row level security;
revoke all on public.whatsapp_followups from public,anon,authenticated,service_role;
grant select (organization_id,handoff_id,state) on public.whatsapp_followups to authenticated;
create policy whatsapp_followups_workspace_read on public.whatsapp_followups for select to authenticated
  using (public.is_org_admin(organization_id));

create table public.whatsapp_received (
  phone_number_id text not null,
  provider_message_id text not null,
  handoff_id uuid not null references public.whatsapp_followups(handoff_id),
  primary key (phone_number_id,provider_message_id)
);
alter table public.whatsapp_received enable row level security;
revoke all on public.whatsapp_received from public,anon,authenticated,service_role;

create function public.reserve_whatsapp_followup(
  p_id uuid,p_org uuid,p_actor uuid,p_phone text,p_digest text
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  insert into public.whatsapp_followups (handoff_id,organization_id,approved_by,phone_number_id,recipient_digest)
    select h.id,h.organization_id,p_actor,p_phone,p_digest
    from public.handoffs h join public.conversations c
      on c.id=h.conversation_id and c.organization_id=h.organization_id
    where h.id=p_id and h.organization_id=p_org and h.status <> 'closed' and c.channel <> 'internal'
      and exists (select 1 from public.memberships m
                  where m.organization_id=p_org and m.user_id=p_actor and m.role in ('owner','admin'))
    on conflict (handoff_id) do nothing;
  return found;
end;
$$;

create function public.finish_whatsapp_followup(
  p_id uuid,p_org uuid,p_state text,p_message text default null
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  thread uuid;
begin
  if p_state is null or p_state not in ('accepted','rejected','uncertain')
     or (p_state='accepted' and p_message is null) then return false; end if;
  update public.whatsapp_followups set state=p_state,provider_message_id=p_message
    where handoff_id=p_id and organization_id=p_org and state='sending';
  if not found then return false; end if;
  if p_state='accepted' then
    select conversation_id into strict thread from public.handoffs where id=p_id and organization_id=p_org;
    insert into public.messages (organization_id,conversation_id,role,content,metadata)
      values (p_org,thread,'system','WhatsApp follow-up accepted by Meta.',jsonb_build_object('channel','whatsapp'));
    update public.conversations set last_message_at=now() where id=thread and organization_id=p_org;
  end if;
  return true;
end;
$$;

create function public.record_whatsapp_reply(
  p_org uuid,p_phone text,p_digest text,p_message text,p_context text,p_text text
) returns text language plpgsql security definer set search_path='' as $$
declare
  matched uuid[];
  handoff uuid;
  thread uuid;
begin
  if exists (select 1 from public.whatsapp_received
      where phone_number_id=p_phone and provider_message_id=p_message)
  then return 'ignored'; end if;

  select array(
    select w.handoff_id from public.whatsapp_followups w
    where w.organization_id=p_org and w.phone_number_id=p_phone and w.recipient_digest=p_digest
      and w.state='accepted'
      and (p_context is null or w.provider_message_id=p_context)
    limit 2
  ) into matched;
  if exists (
    select 1 from public.whatsapp_followups where organization_id=p_org and phone_number_id=p_phone
      and recipient_digest=p_digest and state='sending' and created_at > now()-interval '2 minutes'
  ) and (p_context is null or cardinality(matched)=0) then return 'retry'; end if;
  if cardinality(matched) <> 1 then return 'ignored'; end if;

  handoff := matched[1];
  select conversation_id into thread from public.handoffs
    where id=handoff and organization_id=p_org and status <> 'closed' for update;
  if not found then return 'ignored'; end if;
  insert into public.whatsapp_received values (p_phone,p_message,handoff) on conflict do nothing;
  if not found then return 'ignored'; end if;
  insert into public.messages (organization_id,conversation_id,role,content,metadata)
    values (p_org,thread,'user',p_text,jsonb_build_object('channel','whatsapp'));
  update public.conversations set last_message_at=now() where id=thread and organization_id=p_org;
  return 'recorded';
end;
$$;

revoke all on function public.reserve_whatsapp_followup(uuid,uuid,uuid,text,text),
  public.finish_whatsapp_followup(uuid,uuid,text,text),public.record_whatsapp_reply(uuid,text,text,text,text,text)
  from public,anon,authenticated;
grant execute on function public.reserve_whatsapp_followup(uuid,uuid,uuid,text,text),
  public.finish_whatsapp_followup(uuid,uuid,text,text),public.record_whatsapp_reply(uuid,text,text,text,text,text)
  to service_role;

-- ============================================================
-- 20261126120000_calendar_bookings.sql
-- ============================================================

create table public.calendar_bookings (
  action_key uuid primary key references public.brain_actions(idempotency_key),
  organization_id uuid not null references public.organizations(id),
  calendar_key text not null check (length(calendar_key)=64),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  state text not null default 'held' check (state in ('held','booked','rejected','uncertain')),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index calendar_booking_slots on public.calendar_bookings (calendar_key, starts_at)
  where state in ('held','booked','uncertain');
alter table public.calendar_bookings enable row level security;
revoke all on public.calendar_bookings from public,anon,authenticated,service_role;

create function public.calendar_slot_clear(p_calendar text,p_start timestamptz,p_end timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
  select not exists (
    select 1 from public.calendar_bookings
    where calendar_key=p_calendar and state in ('held','booked','uncertain')
      and starts_at < p_end and ends_at > p_start
  );
$$;

create function public.reserve_calendar_booking(
  p_key uuid,p_org uuid,p_employee uuid,p_conversation uuid,p_calendar text,p_start timestamptz,p_end timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_start <= now() or p_end-p_start not between interval '15 minutes' and interval '8 hours' then return false; end if;
  if not exists (
    select 1 from public.brain_actions
    where idempotency_key=p_key and organization_id=p_org and employee_id=p_employee
      and conversation_id=p_conversation and tool_name='book_calendar_slot'
      and status='executing' and confirmed_at is not null and lease_expires_at > now()
      and (arguments->>'start')::timestamptz=p_start and (arguments->>'end')::timestamptz=p_end
  ) then return false; end if;

  -- Serialize overlapping requests for the configured calendar before any provider write.
  perform pg_advisory_xact_lock(hashtextextended(p_calendar,0));
  if not public.calendar_slot_clear(p_calendar,p_start,p_end) then return false; end if;
  insert into public.calendar_bookings (action_key,organization_id,calendar_key,starts_at,ends_at)
    values (p_key,p_org,p_calendar,p_start,p_end) on conflict do nothing;
  return found;
end;
$$;

create function public.finish_calendar_booking(p_key uuid,p_org uuid,p_state text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_state is null or p_state not in ('booked','rejected','uncertain') then return false; end if;
  update public.calendar_bookings set state=p_state
    where action_key=p_key and organization_id=p_org and state='held';
  return found;
end;
$$;

revoke all on function public.calendar_slot_clear(text,timestamptz,timestamptz),
  public.reserve_calendar_booking(uuid,uuid,uuid,uuid,text,timestamptz,timestamptz),
  public.finish_calendar_booking(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.calendar_slot_clear(text,timestamptz,timestamptz),
  public.reserve_calendar_booking(uuid,uuid,uuid,uuid,text,timestamptz,timestamptz),
  public.finish_calendar_booking(uuid,uuid,text) to service_role;

-- ============================================================
-- 20261127100000_leads_and_campaigns.sql
-- ============================================================

create table public.campaign_leads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  phone text not null check (phone ~ '^\+91[6-9][0-9]{9}$'),
  stage text not null default 'new' check (stage in ('new', 'contacted', 'qualified', 'closed')),
  consent_reference text check (char_length(btrim(consent_reference)) between 3 and 200),
  consent_at timestamptz,
  consent_by uuid references auth.users(id),
  opted_out_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (id, organization_id),
  unique (organization_id, phone)
);

create trigger campaign_leads_set_updated_at before update on public.campaign_leads
  for each row execute function public.set_updated_at();

create table public.call_campaigns (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  employee_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  opening text not null check (char_length(btrim(opening)) between 10 and 400),
  status text not null default 'draft' check (status in ('draft', 'approved', 'rehearsed', 'cancelled')),
  created_by uuid not null references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  finished_by uuid references auth.users(id),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (employee_id, organization_id) references public.ai_employees(id, organization_id)
);

create table public.call_campaign_recipients (
  campaign_id uuid not null,
  organization_id uuid not null,
  lead_id uuid not null,
  approved_consent_at timestamptz,
  outcome text not null default 'pending' check (outcome in ('pending', 'eligible', 'skipped')),
  primary key (campaign_id, lead_id),
  foreign key (campaign_id, organization_id) references public.call_campaigns(id, organization_id),
  foreign key (lead_id, organization_id) references public.campaign_leads(id, organization_id)
);

create index campaign_leads_org_created on public.campaign_leads (organization_id, created_at desc);
create index call_campaigns_org_created on public.call_campaigns (organization_id, created_at desc);
create index call_campaign_recipients_lead on public.call_campaign_recipients (lead_id, organization_id);

alter table public.campaign_leads enable row level security;
alter table public.call_campaigns enable row level security;
alter table public.call_campaign_recipients enable row level security;

revoke all on public.campaign_leads, public.call_campaigns, public.call_campaign_recipients
  from public, anon, authenticated;
grant select on public.campaign_leads, public.call_campaigns, public.call_campaign_recipients to authenticated;

create policy campaign_lead_read on public.campaign_leads
  for select to authenticated using (public.is_org_admin(organization_id));
create policy call_campaign_read on public.call_campaigns
  for select to authenticated using (public.is_org_admin(organization_id));
create policy call_campaign_recipient_read on public.call_campaign_recipients
  for select to authenticated using (public.is_org_admin(organization_id));

create function public.create_campaign_lead(p_org uuid, p_name text, p_phone text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_org_admin(p_org) then raise exception 'Campaign management requires a workspace manager' using errcode = '42501'; end if;
  insert into public.campaign_leads (organization_id, name, phone)
    values (p_org, btrim(p_name), p_phone) returning id into v_id;
  return v_id;
end;
$$;

create function public.update_campaign_lead(
  p_org uuid, p_lead uuid, p_updated_at timestamptz, p_stage text, p_permission text, p_reference text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) then raise exception 'Campaign management requires a workspace manager' using errcode = '42501'; end if;
  if p_permission is null or p_permission not in ('keep', 'grant', 'withdraw')
    or (p_permission = 'grant' and coalesce(char_length(btrim(p_reference)), 0) not between 3 and 200) then
    raise exception 'Invalid phone consent update' using errcode = '22023';
  end if;

  update public.campaign_leads
  set stage = p_stage,
      consent_reference = case when p_permission = 'grant' then btrim(p_reference) else consent_reference end,
      consent_at = case when p_permission = 'grant' then clock_timestamp() else consent_at end,
      consent_by = case when p_permission = 'grant' then auth.uid() else consent_by end,
      opted_out_at = case p_permission when 'grant' then null when 'withdraw' then now() else opted_out_at end
  where id = p_lead and organization_id = p_org and updated_at = p_updated_at;
  return found;
end;
$$;

create function public.create_call_campaign(
  p_org uuid, p_campaign uuid, p_employee uuid, p_name text, p_opening text, p_leads uuid[]
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_org_admin(p_org) then raise exception 'Campaign management requires a workspace manager' using errcode = '42501'; end if;
  if coalesce(cardinality(p_leads), 0) not between 1 and 50 then return false; end if;

  perform 1 from public.ai_employees
  where id = p_employee and organization_id = p_org and status = 'active' for share;
  if not found then return false; end if;

  perform 1 from public.campaign_leads
  where id = any(p_leads) and organization_id = p_org order by id for share;
  if (select count(*) from public.campaign_leads where id = any(p_leads) and organization_id = p_org
    and consent_at is not null and opted_out_at is null and stage <> 'closed') <> cardinality(p_leads) then return false; end if;

  insert into public.call_campaigns (id, organization_id, employee_id, name, opening, created_by)
    values (p_campaign, p_org, p_employee, btrim(p_name), btrim(p_opening), auth.uid())
    on conflict (id) do nothing;
  if not found then
    return exists (select 1 from public.call_campaigns
      where id = p_campaign and organization_id = p_org and created_by = auth.uid());
  end if;

  insert into public.call_campaign_recipients (campaign_id, organization_id, lead_id)
    select p_campaign, p_org, lead_id from unnest(p_leads) as recipients(lead_id);
  return true;
end;
$$;

create function public.transition_call_campaign(p_org uuid, p_campaign uuid, p_step text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_campaign public.call_campaigns%rowtype;
begin
  if not public.is_org_admin(p_org) then raise exception 'Campaign management requires a workspace manager' using errcode = '42501'; end if;
  select * into v_campaign from public.call_campaigns where id = p_campaign and organization_id = p_org for update;
  if not found then return false; end if;

  if p_step = 'cancel' and v_campaign.status in ('draft', 'approved') then
    update public.call_campaigns set status = 'cancelled', finished_at = now(), finished_by = auth.uid() where id = p_campaign;
    return true;
  end if;
  if coalesce(p_step = 'approve' and v_campaign.status = 'draft'
    or p_step = 'rehearse' and v_campaign.status = 'approved', false) = false then return false; end if;

  perform 1 from public.ai_employees
  where id = v_campaign.employee_id and organization_id = p_org and status = 'active' for share;
  if not found then return false; end if;

  perform 1 from public.campaign_leads l
  join public.call_campaign_recipients r on r.lead_id = l.id and r.organization_id = l.organization_id
  where r.campaign_id = p_campaign and r.organization_id = p_org order by l.id for share of l;

  if p_step = 'approve' then
    if exists (select 1 from public.call_campaign_recipients r join public.campaign_leads l
      on l.id = r.lead_id and l.organization_id = r.organization_id where r.campaign_id = p_campaign
      and (l.consent_at is null or l.opted_out_at is not null or l.stage = 'closed')) then return false; end if;

    update public.call_campaign_recipients r set approved_consent_at = l.consent_at
      from public.campaign_leads l where r.campaign_id = p_campaign and l.id = r.lead_id and l.organization_id = r.organization_id;
    update public.call_campaigns set status = 'approved', approved_at = now(), approved_by = auth.uid() where id = p_campaign;
  else
    update public.call_campaign_recipients r
      set outcome = case when l.consent_at = r.approved_consent_at and l.opted_out_at is null
        and l.stage <> 'closed' then 'eligible' else 'skipped' end
      from public.campaign_leads l where r.campaign_id = p_campaign and l.id = r.lead_id and l.organization_id = r.organization_id;
    update public.call_campaigns set status = 'rehearsed', finished_at = now(), finished_by = auth.uid() where id = p_campaign;
  end if;
  return true;
end;
$$;

revoke all on function public.create_campaign_lead(uuid, text, text),
  public.update_campaign_lead(uuid, uuid, timestamptz, text, text, text),
  public.create_call_campaign(uuid, uuid, uuid, text, text, uuid[]),
  public.transition_call_campaign(uuid, uuid, text) from public, anon;

grant execute on function public.create_campaign_lead(uuid, text, text),
  public.update_campaign_lead(uuid, uuid, timestamptz, text, text, text),
  public.create_call_campaign(uuid, uuid, uuid, text, text, uuid[]),
  public.transition_call_campaign(uuid, uuid, text) to authenticated;

-- ============================================================
-- 20261127110000_workspace_analytics.sql
-- ============================================================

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

-- ============================================================
-- 20261127120000_provider_usage.sql
-- ============================================================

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

-- ============================================================
-- 20261127130000_provider_reconciliation.sql
-- ============================================================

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

-- ============================================================
-- 20261127140000_provider_cost_review.sql
-- ============================================================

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

-- ============================================================
-- 20261127150000_customer_pricing_drafts.sql
-- ============================================================

create table public.workspace_pricing_drafts (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  chat_input_paise bigint check (chat_input_paise >= 0),
  chat_output_paise bigint check (chat_output_paise >= 0),
  embedding_paise bigint check (embedding_paise >= 0),
  call_minute_paise bigint check (call_minute_paise >= 0),
  revision integer not null default 1 check (revision > 0),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.workspace_pricing_drafts enable row level security;
revoke all on public.workspace_pricing_drafts from public, anon, authenticated, service_role;

create function public.workspace_pricing_draft(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Pricing drafts require a workspace owner' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'revision', d.revision, 'chat_input_paise', d.chat_input_paise::text,
    'chat_output_paise', d.chat_output_paise::text, 'embedding_paise', d.embedding_paise::text,
    'call_minute_paise', d.call_minute_paise::text
  ) from public.workspace_pricing_drafts d where d.organization_id = p_org);
end;
$$;

create function public.save_workspace_pricing_draft(
  p_org uuid, p_revision integer, p_chat_input_paise bigint, p_chat_output_paise bigint,
  p_embedding_paise bigint, p_call_minute_paise bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Pricing drafts require a workspace owner' using errcode = '42501';
  end if;

  if p_revision = 0 then
    insert into public.workspace_pricing_drafts
      (organization_id, chat_input_paise, chat_output_paise, embedding_paise, call_minute_paise, updated_by)
    values (p_org, p_chat_input_paise, p_chat_output_paise, p_embedding_paise, p_call_minute_paise, auth.uid())
    on conflict (organization_id) do nothing;
  else
    update public.workspace_pricing_drafts
    set chat_input_paise = p_chat_input_paise, chat_output_paise = p_chat_output_paise,
        embedding_paise = p_embedding_paise, call_minute_paise = p_call_minute_paise,
        revision = revision + 1, updated_by = auth.uid(), updated_at = now()
    where organization_id = p_org and revision = p_revision;
  end if;
  return found;
end;
$$;

revoke all on function public.workspace_pricing_draft(uuid),
  public.save_workspace_pricing_draft(uuid, integer, bigint, bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.workspace_pricing_draft(uuid),
  public.save_workspace_pricing_draft(uuid, integer, bigint, bigint, bigint, bigint) to authenticated;

-- ============================================================
-- 20261127160000_invoice_preparation.sql
-- ============================================================

create table public.workspace_approved_prices (
  organization_id uuid not null references public.organizations(id),
  revision integer not null check (revision > 0),
  rates jsonb not null,
  approved_by uuid not null references auth.users(id),
  approved_at timestamptz not null default now(),
  primary key (organization_id, revision)
);

create table public.workspace_invoice_drafts (
  id uuid primary key,
  organization_id uuid not null,
  pricing_revision integer not null,
  recipient text not null check (char_length(btrim(recipient)) between 2 and 120),
  source_reference text not null check (char_length(btrim(source_reference)) between 3 and 120),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  lines jsonb not null,
  subtotal_paise numeric not null check (subtotal_paise >= 0),
  prepared_by uuid not null references auth.users(id),
  prepared_at timestamptz not null default now(),
  foreign key (organization_id, pricing_revision) references public.workspace_approved_prices(organization_id, revision)
);
create index workspace_invoice_drafts_recent on public.workspace_invoice_drafts (organization_id, prepared_at desc, id);
alter table public.workspace_approved_prices enable row level security;
alter table public.workspace_invoice_drafts enable row level security;
revoke all on public.workspace_approved_prices, public.workspace_invoice_drafts from public, anon, authenticated, service_role;

create function public.approve_workspace_invoice_prices(p_org uuid, p_revision integer, p_reviewed boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_draft public.workspace_pricing_drafts%rowtype;
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Invoice preparation requires a workspace owner' using errcode = '42501';
  end if;
  if p_reviewed is distinct from true then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 16));
  select * into v_draft from public.workspace_pricing_drafts where organization_id = p_org and revision = p_revision for share;
  if not found then return false; end if;
  if num_nonnulls(v_draft.chat_input_paise, v_draft.chat_output_paise, v_draft.embedding_paise, v_draft.call_minute_paise) = 0 then return false; end if;
  insert into public.workspace_approved_prices (organization_id, revision, rates, approved_by)
    values (p_org, p_revision, jsonb_build_object(
      'chat_input', v_draft.chat_input_paise::text, 'chat_output', v_draft.chat_output_paise::text,
      'embedding', v_draft.embedding_paise::text, 'call', v_draft.call_minute_paise::text), auth.uid())
    on conflict (organization_id, revision) do nothing;
  return true;
end;
$$;

create function public.prepare_workspace_invoice_draft(
  p_org uuid, p_id uuid, p_revision integer, p_recipient text, p_source text, p_start date, p_end date,
  p_chat_input bigint, p_chat_output bigint, p_embedding bigint, p_call_seconds bigint, p_reviewed boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_prices public.workspace_approved_prices%rowtype;
  v_lines jsonb;
  v_subtotal numeric;
  v_missing integer;
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Invoice preparation requires a workspace owner' using errcode = '42501';
  end if;
  if p_id is null or p_reviewed is distinct from true or p_start is null or p_end is null or p_start > p_end
    or p_end >= (now() at time zone 'Asia/Kolkata')::date
    or num_nonnulls(p_chat_input, p_chat_output, p_embedding, p_call_seconds) <> 4
    or least(p_chat_input, p_chat_output, p_embedding, p_call_seconds) < 0
    or greatest(p_chat_input, p_chat_output, p_embedding, p_call_seconds) = 0 then
    raise exception 'Supply reviewed quantities for a past period' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 16));
  if exists (select 1 from public.workspace_invoice_drafts where id = p_id and organization_id = p_org and prepared_by = auth.uid()) then return p_id; end if;

  select * into v_prices from public.workspace_approved_prices where organization_id = p_org order by revision desc limit 1;
  if not found or v_prices.revision is distinct from p_revision then return null; end if;

  select jsonb_agg(jsonb_build_object('item', item, 'quantity', quantity::text, 'rate_paise', rate::text, 'amount_paise', amount::text) order by ordering),
    sum(amount), (count(*) filter (where rate is null))::integer into v_lines, v_subtotal, v_missing
  from (
    select ordering, item, quantity, (v_prices.rates ->> item)::numeric as rate,
      div(quantity::numeric * (v_prices.rates ->> item)::numeric + divisor / 2, divisor) as amount
    from (values (1,'chat_input',p_chat_input,1000000), (2,'chat_output',p_chat_output,1000000),
      (3,'embedding',p_embedding,1000000), (4,'call',p_call_seconds,60)) lines(ordering,item,quantity,divisor)
    where quantity > 0
  ) calculated;

  if v_missing > 0 then raise exception 'An activity with usage has no approved rate' using errcode = '23514'; end if;
  insert into public.workspace_invoice_drafts (id, organization_id, pricing_revision, recipient, source_reference,
    period_start, period_end, lines, subtotal_paise, prepared_by)
    values (p_id, p_org, p_revision, btrim(p_recipient), btrim(p_source), p_start, p_end, v_lines, v_subtotal, auth.uid())
    on conflict (id) do nothing;
  if not found then return null; end if;
  return p_id;
end;
$$;

create function public.workspace_invoice_preparation(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Invoice preparation requires a workspace owner' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'approved', (select jsonb_build_object('revision', r.revision, 'rates', r.rates)
      from public.workspace_approved_prices r where r.organization_id = p_org order by r.revision desc limit 1),
    'drafts', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'recipient', d.recipient,
      'period_start', d.period_start, 'period_end', d.period_end, 'subtotal_paise', d.subtotal_paise::text)
      order by d.prepared_at desc, d.id), '[]'::jsonb) from (
        select * from public.workspace_invoice_drafts where organization_id = p_org order by prepared_at desc, id limit 30
      ) d));
end;
$$;

create function public.workspace_invoice_draft(p_org uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Invoice preparation requires a workspace owner' using errcode = '42501';
  end if;
  return (select jsonb_build_object('id', d.id, 'recipient', d.recipient, 'source_reference', d.source_reference,
    'period_start', d.period_start, 'period_end', d.period_end, 'pricing_revision', d.pricing_revision,
    'lines', d.lines, 'subtotal_paise', d.subtotal_paise::text)
    from public.workspace_invoice_drafts d where d.organization_id = p_org and d.id = p_id);
end;
$$;

revoke all on function public.approve_workspace_invoice_prices(uuid, integer, boolean),
  public.prepare_workspace_invoice_draft(uuid, uuid, integer, text, text, date, date, bigint, bigint, bigint, bigint, boolean),
  public.workspace_invoice_preparation(uuid), public.workspace_invoice_draft(uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_workspace_invoice_prices(uuid, integer, boolean),
  public.prepare_workspace_invoice_draft(uuid, uuid, integer, text, text, date, date, bigint, bigint, bigint, bigint, boolean),
  public.workspace_invoice_preparation(uuid), public.workspace_invoice_draft(uuid, uuid) to authenticated;

-- ============================================================
-- 20261127170000_launch_readiness.sql
-- ============================================================

-- Keep the service-only readiness probe aligned with the launch schema.
create function public.launch_readiness() returns boolean
  language sql stable set search_path = '' as $$
  select not exists (
    select 1
    from unnest(array[
      'public.organizations', 'public.memberships', 'public.ai_employees',
      'public.knowledge_documents', 'public.knowledge_chunks',
      'public.employee_sessions', 'public.conversations', 'public.messages',
      'public.brain_actions', 'public.handoffs', 'public.audit_events', 'public.rate_limit_windows',
      'public.phone_calls', 'public.phone_outbound_attempts', 'public.whatsapp_followups',
      'public.calendar_bookings', 'public.campaign_leads', 'public.call_campaigns',
      'public.provider_usage_events', 'public.provider_cost_settlements', 'public.workspace_invoice_drafts'
    ]) as required_table(name)
    where to_regclass(name) is null
  );
$$;
revoke all on function public.launch_readiness() from public, anon, authenticated;
grant execute on function public.launch_readiness() to service_role;

-- ============================================================
-- 20261128100000_phone_turn_completion.sql
-- ============================================================

-- Store a caller-requested closing on both legs. Only the existing outbound
-- hangup RPC can claim a carrier-side hangup.
create or replace function public.finish_phone_turn(
  p_conversation uuid, p_turn integer, p_reply text, p_end boolean
) returns boolean language sql security definer set search_path = '' as $$
  with finished as (
    update public.phone_turn_cursors c
    set reply = p_reply, end_call = p_end
    from public.phone_calls p
    where p.conversation_id = p_conversation and c.call_id = p.id
      and p.status = 'answered' and c.turn = p_turn and c.reply is null
    returning 1
  )
  select exists (select 1 from finished);
$$;

-- ============================================================
-- 20261212090000_public_chat_turns.sql
-- ============================================================

-- Reserve one unit before generation. A started attempt consumes its reservation
-- even if the provider fails, since the provider may already have processed it.
create table public.public_chat_turns (
  session_id uuid not null references public.employee_sessions(id) on delete cascade,
  turn_id uuid not null,
  primary key (session_id, turn_id)
);
alter table public.public_chat_turns enable row level security;
revoke all on public.public_chat_turns from public, anon, authenticated;
grant select, insert on public.public_chat_turns to service_role;

create function public.reserve_chat_turn(
  p_session uuid, p_org uuid, p_employee uuid, p_turn uuid, p_limit integer
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  current_count integer;
begin
  select message_count into current_count from public.employee_sessions
    where id = p_session and organization_id = p_org and employee_id = p_employee
      and status = 'active' and expires_at > now()
    for update;
  if not found then return 'expired'; end if;
  if exists (select 1 from public.public_chat_turns where session_id = p_session and turn_id = p_turn)
    then return 'duplicate'; end if;
  if p_limit is null or current_count >= least(p_limit, 100000) then return 'limit'; end if;
  insert into public.public_chat_turns(session_id, turn_id) values (p_session, p_turn);
  update public.employee_sessions set message_count = message_count + 1, last_seen_at = now()
    where id = p_session;
  return 'reserved';
end;
$$;
revoke all on function public.reserve_chat_turn(uuid,uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.reserve_chat_turn(uuid,uuid,uuid,uuid,integer) to service_role;

-- A confirmation can finish the last allowed chat turn. Count it exactly
-- once when the single-use claim succeeds, without re-reading a stale count.
create function public.count_chat_confirmation() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.employee_sessions s
    set message_count = s.message_count + 1, last_seen_at = now()
    from public.conversations c
    where c.id = new.conversation_id and c.session_id = s.id
      and c.organization_id = new.organization_id and c.employee_id = new.employee_id;
  return new;
end;
$$;
revoke all on function public.count_chat_confirmation() from public, anon, authenticated;
create trigger count_chat_confirmation after update of confirmed_at on public.brain_actions
  for each row when (old.confirmed_at is null and new.confirmed_at is not null)
  execute function public.count_chat_confirmation();

-- ============================================================
-- 20261212110000_knowledge_recovery.sql
-- ============================================================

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

-- ============================================================
-- 20261212120000_verified_brain_effects.sql
-- ============================================================

-- Commit the receipt and conversation entry in the same transaction as the
-- local evidence. A process can then stop before responding to the customer.
create function public.record_verified_brain_effect()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  action_row public.brain_actions;
  effect_key uuid;
  tool text;
  receipt_summary text;
  receipt_reference text;
  handoff_employee uuid;
  handoff_conversation uuid;
begin
  if tg_table_name = 'handoffs' then
    effect_key := new.idempotency_key;
    handoff_employee := new.employee_id;
    handoff_conversation := new.conversation_id;
    tool := 'request_human_handoff';
    receipt_summary := 'Your follow-up request is recorded for a teammate to review.';
    receipt_reference := left(new.id::text, 8);
  else
    effect_key := new.action_key;
    tool := 'book_calendar_slot';
    receipt_summary := format('Your appointment is booked from %s to %s (UTC).',
      to_char(new.starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI'),
      to_char(new.ends_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI'));
    receipt_reference := right(replace(effect_key::text, '-', ''), 8);
  end if;

  update public.brain_actions a
  set status = 'executed', lease_owner = null, lease_expires_at = null, error = null,
      execution_result = jsonb_build_object('verified', true, 'summary', receipt_summary,
        'reference', receipt_reference, 'timelineRecorded', true)
  where a.idempotency_key = effect_key and a.organization_id = new.organization_id
    and a.tool_name = tool and a.status = 'executing' and a.confirmed_at is not null
    and (tool <> 'request_human_handoff'
      or (a.employee_id = handoff_employee and a.conversation_id = handoff_conversation))
  returning a.* into action_row;
  -- Handoffs produced by other supported workflows have no Brain action.
  if not found then return new; end if;

  insert into public.messages (organization_id, conversation_id, role, content, metadata)
  values (action_row.organization_id, action_row.conversation_id, 'assistant',
    receipt_summary || ' Reference ' || receipt_reference || '.',
    jsonb_build_object('actionId', action_row.id, 'toolName', tool, 'verified', true, 'reference', receipt_reference));

  update public.conversations set last_message_at = now(),
      status = case when tool = 'request_human_handoff' and status = 'open'
        then 'handoff' else status end
  where id = action_row.conversation_id and organization_id = action_row.organization_id;

  return new;
end;
$$;

revoke all on function public.record_verified_brain_effect() from public, anon, authenticated, service_role;
create trigger handoffs_record_verified_effect after insert on public.handoffs
for each row execute function public.record_verified_brain_effect();
create trigger calendar_record_verified_effect after update of state on public.calendar_bookings
for each row when (old.state = 'held' and new.state = 'booked')
execute function public.record_verified_brain_effect();

-- ============================================================
-- 20261212130000_employee_integrity.sql
-- ============================================================

-- Both employee and session deletion used to cascade into retained transcripts.
alter table public.conversations
  drop constraint conversations_employee_fk,
  add constraint conversations_employee_fk foreign key (employee_id, organization_id)
    references public.ai_employees(id, organization_id) on delete no action,
  drop constraint conversations_session_fk,
  add constraint conversations_session_fk foreign key (session_id, employee_id, organization_id)
    references public.employee_sessions(id, employee_id, organization_id) on delete no action;

alter policy ai_employees_delete_managers on public.ai_employees
  using (public.is_org_admin(organization_id) and status = 'archived');

-- Invoke with the manager's own privileges. The employee row serializes edits.
create function public.save_employee_configuration(
  p_organization uuid, p_employee uuid, p_updated_at timestamptz,
  p_fields jsonb, p_documents uuid[]
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  fields public.ai_employees%rowtype;
  saved_id uuid;
  documents uuid[];
begin
  if not public.is_org_admin(p_organization) then
    raise exception 'Employee configuration requires a workspace manager' using errcode = '42501';
  end if;
  select * into fields from jsonb_populate_record(null::public.ai_employees, p_fields);

  if p_employee is null then
    insert into public.ai_employees (
      organization_id, name, role_title, persona, tone, languages, goals, knowledge_access,
      allowed_tools, greeting, escalation_message, widget_enabled, allowed_origins, status
    ) values (
      p_organization, fields.name, fields.role_title, fields.persona, fields.tone,
      fields.languages, fields.goals, fields.knowledge_access, fields.allowed_tools,
      fields.greeting, fields.escalation_message, fields.widget_enabled, fields.allowed_origins, 'draft'
    ) returning id into saved_id;
  else
    update public.ai_employees e
    set name = fields.name, role_title = fields.role_title, persona = fields.persona,
      tone = fields.tone, languages = fields.languages, goals = fields.goals,
      knowledge_access = fields.knowledge_access, allowed_tools = fields.allowed_tools,
      greeting = fields.greeting, escalation_message = fields.escalation_message,
      widget_enabled = fields.widget_enabled, allowed_origins = fields.allowed_origins
    where e.id = p_employee and e.organization_id = p_organization
      and e.updated_at = p_updated_at
    returning e.id into saved_id;
    if saved_id is null then
      raise exception 'Employee changed or unavailable' using errcode = '40001';
    end if;
  end if;

  if fields.knowledge_access = 'selected' then
    documents := array(select distinct id from unnest(p_documents) as requested(id) order by id);
    if (select count(*) from public.knowledge_documents d
        where d.organization_id = p_organization and d.id = any(documents)) <> cardinality(documents) then
      raise exception 'Selected document is unavailable' using errcode = '23503';
    end if;
  end if;

  delete from public.employee_knowledge_scopes
    where employee_id = saved_id and organization_id = p_organization;
  insert into public.employee_knowledge_scopes (employee_id, organization_id, document_id)
    select saved_id, p_organization, id from unnest(documents) as selected(id);
  return saved_id;
end;
$$;
revoke all on function public.save_employee_configuration(uuid,uuid,timestamptz,jsonb,uuid[])
  from public, anon;
grant execute on function public.save_employee_configuration(uuid,uuid,timestamptz,jsonb,uuid[])
  to authenticated;

-- ============================================================
-- 20261212140000_recovery_readiness.sql
-- ============================================================

-- Older installations can pass launch_readiness() without the recovery RPCs.
-- Give this app version its own gate and keep the old gate usable during rollback.
create function public.launch_readiness_20261212() returns boolean
language sql stable set search_path = '' as $$
  select public.launch_readiness()
    and to_regclass('public.public_chat_turns') is not null
    and to_regclass('public.knowledge_index_batches') is not null
    and not exists (
      select 1 from unnest(array[
        'public.reserve_chat_turn(uuid,uuid,uuid,uuid,integer)',
        'public.claim_knowledge_index(uuid,text,public.knowledge_source,jsonb,text,text,text,uuid)',
        'public.stage_knowledge_batch(uuid,uuid,uuid,integer,jsonb)',
        'public.finish_knowledge_index(uuid,uuid,uuid,text,integer)',
        'public.abort_knowledge_index(uuid,uuid,uuid,text)',
        'public.save_employee_configuration(uuid,uuid,timestamptz,jsonb,uuid[])'
      ]) required(signature)
      where to_regprocedure(signature) is null
    )
    and exists (
      select 1 from pg_catalog.pg_proc
      where oid = to_regprocedure('public.finish_phone_turn(uuid,integer,text,boolean)')
        and prosrc like '%end_call = p_end%' and prosrc not like '%p.direction%'
    )
    and exists (
      select 1 from pg_catalog.pg_trigger
      where tgfoid = to_regprocedure('public.count_chat_confirmation()')
        and tgrelid = 'public.brain_actions'::regclass and tgname = 'count_chat_confirmation'
        and tgenabled in ('O','A')
    )
    and (select count(*) = 2 from pg_catalog.pg_trigger
      where tgfoid = to_regprocedure('public.record_verified_brain_effect()')
        and tgenabled in ('O','A')
        and (tgrelid,tgname) in (
          ('public.handoffs'::regclass, 'handoffs_record_verified_effect'),
          ('public.calendar_bookings'::regclass, 'calendar_record_verified_effect')
        ))
    and (select count(*) = 2 from pg_catalog.pg_constraint
      where conrelid = 'public.conversations'::regclass
        and conname in ('conversations_employee_fk','conversations_session_fk')
        and confdeltype = 'a');
$$;

revoke all on function public.launch_readiness_20261212() from public, anon, authenticated;
grant execute on function public.launch_readiness_20261212() to service_role;

-- ============================================================
-- 20261213090000_phone_recovery.sql
-- ============================================================

-- Never run a side effect a second time to recover a lost phone response.
alter table public.phone_turn_cursors add column claimed_at timestamptz;
alter table public.phone_calls add column hangup_outcome text
  check (hangup_outcome in ('accepted','rejected','uncertain'));

-- A crashed process may leave a null reply. Resolve only on matching replay
-- or advancement to the next turn, while holding both the leg and cursor locks.
create or replace function public.begin_phone_turn(
  p_organization uuid, p_employee uuid, p_leg text, p_turn integer, p_digest text, p_greeting text, p_direction text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  leg public.phone_calls;
  cursor_row public.phone_turn_cursors;
begin
  select * into leg from public.phone_calls
  where organization_id=p_organization and employee_id=p_employee and carrier='exotel-leg'
    and carrier_call_id=p_leg and direction=p_direction and p_direction in ('inbound','outbound')
  for update;
  if not found or leg.status <> 'answered' or not exists (
    select 1 from public.ai_employees where id=p_employee and organization_id=p_organization and status='active'
  ) then return jsonb_build_object('kind','unavailable'); end if;

  if leg.conversation_id is null then
    if p_turn <> 0 then return jsonb_build_object('kind','conflict'); end if;
    insert into public.conversations (organization_id, employee_id, channel)
      values (p_organization,p_employee,'phone') returning id into leg.conversation_id;
    insert into public.messages (organization_id,conversation_id,role,content)
      values (p_organization,leg.conversation_id,'assistant',p_greeting);
    update public.phone_calls set conversation_id=leg.conversation_id where id=leg.id;
    insert into public.phone_turn_cursors (call_id, turn, text_digest, reply) values (leg.id,0,p_digest,p_greeting);
    return jsonb_build_object('kind','reply','text',p_greeting);
  end if;

  select * into strict cursor_row from public.phone_turn_cursors where call_id=leg.id for update;
  if cursor_row.reply is null and
      (cursor_row.claimed_at is null or cursor_row.claimed_at <= clock_timestamp() - interval '60 seconds')
      and ((p_turn=cursor_row.turn and p_digest=cursor_row.text_digest) or p_turn=cursor_row.turn+1) then
    cursor_row.reply := 'I could not verify the previous response. Please check with the team before repeating a request.';
    update public.phone_turn_cursors set reply=cursor_row.reply where call_id=leg.id;
  end if;
  if cursor_row.turn=p_turn and cursor_row.text_digest=p_digest and cursor_row.reply is not null then
    return jsonb_build_object('kind','reply','text',cursor_row.reply,'endCall',cursor_row.end_call);
  end if;
  if cursor_row.end_call or cursor_row.reply is null or p_turn <> cursor_row.turn+1 then
    return jsonb_build_object('kind','conflict');
  end if;
  update public.phone_turn_cursors set turn=p_turn,text_digest=p_digest,reply=null,claimed_at=clock_timestamp() where call_id=leg.id;
  return jsonb_build_object('kind','generate','conversationId',leg.conversation_id);
end;
$$;

-- A null result after a claim means the provider outcome remains unknown.
-- Only the first dispatch may write a terminal outcome. Reads never redial.
create function public.phone_hangup_outcome(p_org uuid,p_employee uuid,p_leg text,p_result text)
returns text language plpgsql security definer set search_path='' as $$
declare outcome text;
begin
  if p_result is not null then
    update public.phone_calls set hangup_outcome=p_result
      where organization_id=p_org and employee_id=p_employee and carrier='exotel-leg'
        and carrier_call_id=p_leg and direction='outbound' and hangup_requested
        and hangup_outcome is null;
  end if;
  select hangup_outcome into outcome from public.phone_calls
    where organization_id=p_org and employee_id=p_employee and carrier='exotel-leg'
      and carrier_call_id=p_leg and direction='outbound' and hangup_requested;
  return outcome;
end;
$$;
revoke all on function public.phone_hangup_outcome(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.phone_hangup_outcome(uuid,uuid,text,text) to service_role;

create function public.launch_readiness_20261213() returns boolean
language sql stable set search_path='' as $$
  select public.launch_readiness_20261212()
    and to_regprocedure('public.phone_hangup_outcome(uuid,uuid,text,text)') is not null
    and exists (select 1 from pg_catalog.pg_attribute
      where attrelid='public.phone_turn_cursors'::regclass and attname='claimed_at' and not attisdropped);
$$;
revoke all on function public.launch_readiness_20261213() from public,anon,authenticated;
grant execute on function public.launch_readiness_20261213() to service_role;

-- ============================================================
-- 20261213120000_knowledge_query_words.sql
-- ============================================================

-- 20261212110000 required every question word to appear in the document, so a
-- natural question such as "What is the car price?" matched nothing while the
-- same words without "what/is/the" matched. Rank with any meaningful word of the
-- question instead, drop filler words, and keep the same relevance floor.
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
  select c.id,c.document_id,c.title,c.content,
    (c.lexical + case when c.cosine between 0.55 and 1.00001 then c.cosine else 0 end)::real as score
  from candidate c where c.lexical > 0 or c.cosine between 0.55 and 1.00001
  order by score desc,c.chunk_index,c.id limit least(greatest(coalesce(p_limit,6),1),20);
$$;
revoke all on function public.rank_employee_knowledge(public.ai_employees,vector,text,text,integer)
  from public, anon, authenticated, service_role;

-- ============================================================
-- 20261213143000_employee_brief.sql
-- ============================================================

-- Only profile choices are persisted. The private job brief stays in the browser.
create function public.valid_employee_fields(items text[]) returns boolean
language sql immutable strict set search_path='' as $$
  select cardinality(items) <= 8
    and coalesce(array_ndims(items),1) = 1
    and items <@ array['name','phone','email','service','course','date','time','city']
    and cardinality(items) = (select count(distinct item) from unnest(items) item);
$$;

alter table public.ai_employees
  add column voice_profile text not null default 'default'
    check (voice_profile in ('default','calm','warm','bright')),
  add column capture_fields text[] not null default '{}'
    check (public.valid_employee_fields(capture_fields));

grant insert (voice_profile, capture_fields), update (voice_profile, capture_fields)
  on public.ai_employees to authenticated;

-- Preserve optimistic locking and atomic document replacement. Older saves
-- that omit the new settings keep the last manager's choices on edit.
create or replace function public.save_employee_configuration(
  p_organization uuid, p_employee uuid, p_updated_at timestamptz,
  p_fields jsonb, p_documents uuid[]
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  fields public.ai_employees%rowtype;
  saved_id uuid;
  documents uuid[];
begin
  if not public.is_org_admin(p_organization) then
    raise exception 'Employee configuration requires a workspace manager' using errcode = '42501';
  end if;
  select * into fields from jsonb_populate_record(null::public.ai_employees, p_fields);

  if p_employee is null then
    insert into public.ai_employees (
      organization_id, name, role_title, persona, tone, languages, goals, knowledge_access,
      allowed_tools, greeting, escalation_message, widget_enabled, allowed_origins, voice_profile, capture_fields, status
    ) values (
      p_organization, fields.name, fields.role_title, fields.persona, fields.tone,
      fields.languages, fields.goals, fields.knowledge_access, fields.allowed_tools,
      fields.greeting, fields.escalation_message, fields.widget_enabled, fields.allowed_origins,
      coalesce(fields.voice_profile,'default'), coalesce(fields.capture_fields,'{}'::text[]), 'draft'
    ) returning id into saved_id;
  else
    update public.ai_employees e
    set name = fields.name, role_title = fields.role_title, persona = fields.persona,
      tone = fields.tone, languages = fields.languages, goals = fields.goals,
      knowledge_access = fields.knowledge_access, allowed_tools = fields.allowed_tools,
      greeting = fields.greeting, escalation_message = fields.escalation_message,
      widget_enabled = fields.widget_enabled, allowed_origins = fields.allowed_origins,
      voice_profile = coalesce(fields.voice_profile,e.voice_profile),
      capture_fields = coalesce(fields.capture_fields,e.capture_fields)
    where e.id = p_employee and e.organization_id = p_organization
      and e.updated_at = p_updated_at
    returning e.id into saved_id;
    if saved_id is null then
      raise exception 'Employee changed or unavailable' using errcode = '40001';
    end if;
  end if;

  if fields.knowledge_access = 'selected' then
    documents := array(select distinct id from unnest(p_documents) as requested(id) order by id);
    if (select count(*) from public.knowledge_documents d
        where d.organization_id = p_organization and d.id = any(documents)) <> cardinality(documents) then
      raise exception 'Selected document is unavailable' using errcode = '23503';
    end if;
  end if;

  delete from public.employee_knowledge_scopes
    where employee_id = saved_id and organization_id = p_organization;
  insert into public.employee_knowledge_scopes (employee_id, organization_id, document_id)
    select saved_id, p_organization, id from unnest(documents) as selected(id);
  return saved_id;
end;
$$;
revoke all on function public.save_employee_configuration(uuid,uuid,timestamptz,jsonb,uuid[])
  from public, anon;
grant execute on function public.save_employee_configuration(uuid,uuid,timestamptz,jsonb,uuid[])
  to authenticated;

create function public.launch_readiness_employee_brief() returns boolean
language sql stable set search_path='' as $$
  select public.launch_readiness_20261213()
    and (select count(*)=2 from pg_catalog.pg_attribute
      where attrelid='public.ai_employees'::regclass
        and attname in ('voice_profile','capture_fields') and not attisdropped);
$$;
revoke all on function public.launch_readiness_employee_brief() from public,anon,authenticated;
grant execute on function public.launch_readiness_employee_brief() to service_role;

-- ============================================================
-- 20261213164500_employee_revisions.sql
-- ============================================================

-- Keep conversation behaviour stable. Access rules, tools and lifecycle always come
-- from the current employee. Reverting an earlier profile cannot restore revoked access.
create table public.employee_revisions (
  employee_id uuid not null,
  organization_id uuid not null,
  revision integer not null check (revision>0),
  profile jsonb not null,
  trial boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  primary key (employee_id,organization_id,revision),
  foreign key (employee_id,organization_id) references public.ai_employees(id,organization_id) on delete cascade
);
alter table public.employee_revisions enable row level security;
revoke all on public.employee_revisions from public,anon,authenticated,service_role;
grant select on public.employee_revisions to authenticated,service_role;
create policy revision_managers on public.employee_revisions for select to authenticated
using (public.is_org_admin(organization_id));

create function public.employee_profile(e public.ai_employees) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_build_object('name',e.name,'role_title',e.role_title,'persona',e.persona,'tone',e.tone,
    'languages',e.languages,'goals',e.goals,'greeting',e.greeting,'escalation_message',e.escalation_message,
    'voice_profile',e.voice_profile,'capture_fields',e.capture_fields);
$$;
revoke all on function public.employee_profile(public.ai_employees) from public,anon,authenticated;
create function public.capture_employee_revision() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and public.employee_profile(new)=public.employee_profile(old) then return new; end if;
  insert into public.employee_revisions(employee_id,organization_id,revision,profile)
    values(new.id,new.organization_id,coalesce((select max(revision) from public.employee_revisions
      where employee_id=new.id and organization_id=new.organization_id),0)+1,public.employee_profile(new));
  return new;
end;
$$;
revoke all on function public.capture_employee_revision() from public,anon,authenticated;
create trigger employee_revision_capture after insert or update on public.ai_employees
for each row execute function public.capture_employee_revision();

insert into public.employee_revisions(employee_id,organization_id,revision,profile,created_by)
  select e.id,e.organization_id,1,public.employee_profile(e),null from public.ai_employees e on conflict do nothing;

-- Pre-upgrade conversations start at the migration baseline. New conversations
-- take the latest released profile unless a manager explicitly opens a private trial.
alter table public.conversations add column profile_revision integer not null default 1;
alter table public.conversations alter column profile_revision drop default;
alter table public.conversations add constraint conversation_revision_fk
  foreign key (employee_id,organization_id,profile_revision)
  references public.employee_revisions(employee_id,organization_id,revision);
create index conversation_revision_idx on public.conversations(employee_id,organization_id,profile_revision);
create function public.pin_employee_revision() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if (old.profile_revision,old.organization_id,old.employee_id) is distinct from
       (new.profile_revision,new.organization_id,new.employee_id) then
      raise exception 'Conversation profile is immutable' using errcode='23514';
    end if;
    return new;
  end if;
  if new.profile_revision is not null and new.channel <> 'internal' then
    raise exception 'Only internal sessions can choose a profile' using errcode='23514';
  end if;
  if new.profile_revision is null then
    select max(revision) into new.profile_revision from public.employee_revisions
      where employee_id=new.employee_id and organization_id=new.organization_id and not trial;
    if new.profile_revision is null then raise exception 'Employee unavailable' using errcode='23503'; end if;
  end if;
  return new;
end;
$$;
revoke all on function public.pin_employee_revision() from public,anon,authenticated;
create trigger conversation_pin before insert or update of profile_revision,organization_id,employee_id on public.conversations
for each row execute function public.pin_employee_revision();

create function public.stage_employee_profile(p_org uuid,p_employee uuid,p_stamp timestamptz,p_profile jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  e public.ai_employees%rowtype;
  v integer;
begin
  if public.is_org_admin(p_org) is not true then raise exception 'Manager required' using errcode='42501'; end if;
  select * into e from public.ai_employees where id=p_employee and organization_id=p_org
    and status <> 'archived' and updated_at=p_stamp for update;
  if not found then raise exception 'Stale profile' using errcode='40001'; end if;
  select * into e from jsonb_populate_record(e,p_profile);
  if (length(trim(e.name)) between 2 and 80 and length(trim(e.role_title)) between 2 and 80
    and length(trim(e.persona)) between 10 and 8000 and length(trim(e.tone)) between 2 and 80
    and length(e.greeting) <=400 and length(trim(e.escalation_message)) between 2 and 400
    and cardinality(e.languages) between 1 and 8 and cardinality(e.goals)<=10
    and array_ndims(e.languages)=1 and coalesce(array_ndims(e.goals),1)=1
    and not exists (select 1 from unnest(e.languages || e.goals) x where x is null or btrim(x)='')
    and e.voice_profile in ('default','bright','warm','calm') and public.valid_employee_fields(e.capture_fields)
    and pg_column_size(p_profile)<65536) is not true then
    raise exception 'Invalid trial settings' using errcode='23514';
  end if;
  select coalesce(max(revision),0)+1 into v from public.employee_revisions
    where employee_id=p_employee and organization_id=p_org;
  insert into public.employee_revisions(employee_id,organization_id,revision,profile,trial)
    values(p_employee,p_org,v,public.employee_profile(e),true);
  return v;
end;
$$;

create function public.release_employee_profile(p_org uuid,p_employee uuid,p_revision integer,p_stamp timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare
  r public.employee_revisions%rowtype;
  e public.ai_employees%rowtype;
begin
  if public.is_org_admin(p_org) is not true then raise exception 'Manager required' using errcode='42501'; end if;
  perform 1 from public.ai_employees where organization_id=p_org and id=p_employee and updated_at=p_stamp
    and status <> 'archived' for update;
  if not found then raise exception 'Stale profile' using errcode='40001'; end if;
  select * into strict r from public.employee_revisions
    where employee_id=p_employee and organization_id=p_org and revision=p_revision;
  if r.trial and not exists (
    select 1 from public.conversations c join public.messages m
      on c.organization_id=m.organization_id and c.id=m.conversation_id
    where c.organization_id=p_org and c.employee_id=p_employee and c.profile_revision=p_revision
      and c.channel='internal' and m.role='assistant' and m.metadata->>'blocked' is distinct from 'true'
      and m.metadata->>'providerFailed' is distinct from 'true'
  ) then raise exception 'Test this version in the Playground first' using errcode='23514'; end if;
  select * into e from jsonb_populate_record(null::public.ai_employees,r.profile);
  update public.ai_employees set name=e.name,role_title=e.role_title,persona=e.persona,
    tone=e.tone,languages=e.languages,goals=e.goals,greeting=e.greeting,escalation_message=e.escalation_message,
    voice_profile=e.voice_profile,capture_fields=e.capture_fields
    where id=p_employee and organization_id=p_org;
end;
$$;
revoke all on function public.stage_employee_profile(uuid,uuid,timestamptz,jsonb),
  public.release_employee_profile(uuid,uuid,integer,timestamptz) from public,anon;
grant execute on function public.stage_employee_profile(uuid,uuid,timestamptz,jsonb),
  public.release_employee_profile(uuid,uuid,integer,timestamptz) to authenticated;

-- ============================================================
-- 20261213165000_reviewed_facts.sql
-- ============================================================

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

-- ============================================================
-- 20261213165500_lead_intake.sql
-- ============================================================

-- A key authenticates intake and status for one employee only. Incoming events
-- create a human review task. They never grant consent, book a slot or dial.
create table public.intake_keys (
  employee_id uuid primary key,
  organization_id uuid not null,
  key_hash text not null unique check (key_hash ~ '^[a-f0-9]{64}$'),
  changed_by uuid not null default auth.uid(),
  changed_at timestamptz not null default now(),
  foreign key(employee_id,organization_id) references public.ai_employees(id,organization_id) on delete cascade
);
create table public.intake_requests (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  requested_at timestamptz not null default clock_timestamp()
);
create index intake_requests_time on public.intake_requests(organization_id,requested_at);

create table public.intake_tasks (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null,
  organization_id uuid not null,
  lead_id uuid not null,
  source text not null check (source in ('form','crm')),
  course text check (length(course) between 1 and 100),
  status text not null default 'pending' check (status in ('pending','reviewed','cancelled')),
  created_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  finished_by uuid,
  unique (employee_id,organization_id,id),
  foreign key (employee_id,organization_id) references public.ai_employees(id,organization_id),
  foreign key (lead_id,organization_id) references public.campaign_leads(id,organization_id)
);
create index intake_daily on public.intake_tasks(employee_id,created_at);
create index intake_queue on public.intake_tasks(organization_id,status,created_at desc);
create index intake_dedupe on public.intake_tasks(lead_id,employee_id,created_at desc);
create table public.intake_events (
  employee_id uuid not null,
  organization_id uuid not null,
  source text not null check(source in ('form','crm')),
  event_id text not null check (event_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  payload_hash text not null check (length(payload_hash)=64),
  task_id uuid not null,
  primary key(employee_id,source,event_id),
  foreign key (employee_id,organization_id,task_id) references public.intake_tasks(employee_id,organization_id,id)
);
alter table public.intake_keys enable row level security;
alter table public.intake_requests enable row level security;
alter table public.intake_tasks enable row level security;
alter table public.intake_events enable row level security;
revoke all on public.intake_keys,public.intake_requests,public.intake_tasks,public.intake_events
  from public,anon,authenticated,service_role;
grant select on public.intake_tasks to authenticated;
create policy review_queue_managers on public.intake_tasks for select to authenticated
  using (public.is_org_admin(organization_id));

create function public.set_intake_key(p_org uuid,p_employee uuid,p_hash text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if public.is_org_admin(p_org) is not true or not exists(select 1 from public.ai_employees
    where id=p_employee and organization_id=p_org and status<>'archived') then
    raise exception 'Manager required' using errcode='42501';
  end if;
  if p_hash is null then
    delete from public.intake_keys where employee_id=p_employee and organization_id=p_org;
  else
    insert into public.intake_keys(employee_id,organization_id,key_hash)
      values(p_employee,p_org,p_hash) on conflict (employee_id) do update
      set key_hash=excluded.key_hash,changed_at=now(),changed_by=auth.uid();
  end if;
end;
$$;

create function public.finish_intake_task(p_org uuid,p_task uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if public.is_org_admin(p_org) is not true then raise exception 'Manager required' using errcode='42501'; end if;
  update public.intake_tasks set status='reviewed',finished_at=clock_timestamp(),finished_by=auth.uid()
    where id=p_task and organization_id=p_org and status='pending';
  if not found then raise exception 'Task unavailable' using errcode='40001'; end if;
end;
$$;
revoke all on function public.set_intake_key(uuid,uuid,text),public.finish_intake_task(uuid,uuid) from public,anon;
grant execute on function public.set_intake_key(uuid,uuid,text),public.finish_intake_task(uuid,uuid) to authenticated;

create function public.cancel_opted_out_reviews() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.intake_tasks set status='cancelled',finished_at=clock_timestamp(),finished_by=auth.uid()
    where lead_id=new.id and organization_id=new.organization_id and status='pending';
  return new;
end;
$$;
revoke all on function public.cancel_opted_out_reviews() from public,anon,authenticated;
create trigger cancel_opted_out_reviews after update of opted_out_at on public.campaign_leads
for each row when (new.opted_out_at is not null) execute function public.cancel_opted_out_reviews();

create function public.intake_request(p_employee uuid,p_hash text,p_event jsonb,p_reference uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  stamp timestamptz;
  lead public.campaign_leads%rowtype;
  task public.intake_tasks%rowtype;
  previous public.intake_events%rowtype;
  fingerprint text;
  result_kind text := 'duplicate';
begin
  select k.organization_id into org from public.intake_keys k
    join public.ai_employees e on e.organization_id=k.organization_id and e.id=k.employee_id
    where k.employee_id=p_employee and k.key_hash=p_hash and e.status in ('draft','active') for share of k,e;
  if org is null then return '{"kind":"denied"}'; end if;

  perform pg_advisory_xact_lock(hashtextextended(org::text, 5894));
  stamp:=clock_timestamp();
  delete from public.intake_requests where organization_id=org and requested_at<=stamp-interval '1 minute';
  if (select count(*) from public.intake_requests where organization_id=org)>=120 then return '{"kind":"rate"}'; end if;
  insert into public.intake_requests values(org,stamp);

  if p_reference is not null then
    select * into task from public.intake_tasks where organization_id=org and employee_id=p_employee and id=p_reference;
    if not found then return '{"kind":"missing"}'; end if;
    return jsonb_build_object('kind','status','reference',task.id,'status',task.status);
  end if;
  if (p_event->>'source' in ('form','crm') and p_event->>'event_id' ~ '^[A-Za-z0-9_-]{1,100}$'
    and p_event->>'phone' ~ '^\+91[6-9][0-9]{9}$' and length(btrim(p_event->>'name')) between 2 and 80
    and (p_event->>'course' is null or length(p_event->>'course') between 1 and 100)) is not true then
    return '{"kind":"invalid"}';
  end if;
  fingerprint:=encode(sha256(convert_to(p_event::text,'UTF8')),'hex');
  select * into previous from public.intake_events where organization_id=org and employee_id=p_employee
    and source=p_event->>'source' and event_id=p_event->>'event_id';
  if found then
    if previous.payload_hash<>fingerprint then return '{"kind":"conflict"}'; end if;
    select * into strict task from public.intake_tasks where id=previous.task_id and organization_id=org and employee_id=p_employee;
    return jsonb_build_object('kind','duplicate','reference',task.id,'status',task.status);
  end if;
  select * into lead from public.campaign_leads where organization_id=org and phone=p_event->>'phone' for update;
  if lead.opted_out_at is not null then return '{"kind":"suppressed"}'; end if;
  select * into task from public.intake_tasks where organization_id=org and employee_id=p_employee
    and lead_id=lead.id and created_at>stamp-interval '5 minutes' order by created_at desc limit 1;
  if not found then
    if (select count(*) from public.intake_tasks where organization_id=org and employee_id=p_employee
        and created_at>=date_trunc('day',stamp,'Asia/Kolkata'))>=1000 then return '{"kind":"daily"}'; end if;
    if lead.id is null then
      insert into public.campaign_leads(organization_id,name,phone)
        values(org,btrim(p_event->>'name'),p_event->>'phone') on conflict(organization_id,phone) do nothing;
      select * into strict lead from public.campaign_leads where organization_id=org and phone=p_event->>'phone' for update;
      if lead.opted_out_at is not null then return '{"kind":"suppressed"}'; end if;
    end if;
    insert into public.intake_tasks(organization_id,employee_id,lead_id,source,course,created_at)
      values(org,p_employee,lead.id,p_event->>'source',p_event->>'course',stamp) returning * into task;
    result_kind:='accepted';
  end if;
  insert into public.intake_events(organization_id,employee_id,source,event_id,payload_hash,task_id)
    values(org,p_employee,p_event->>'source',p_event->>'event_id',fingerprint,task.id);
  return jsonb_build_object('kind',result_kind,'reference',task.id,'status',task.status);
end;
$$;
revoke all on function public.intake_request(uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.intake_request(uuid,text,jsonb,uuid) to service_role;

-- ============================================================
-- 20261213170000_outcome_reviews.sql
-- ============================================================

-- Immutable assessment snapshots. A manager records sentiment separately from evidence.
create table public.conversation_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  conversation_id uuid not null,
  reviewed_by uuid not null default auth.uid(),
  reviewed_at timestamptz not null default now(),
  sentiment text not null check (sentiment in ('positive','neutral','negative','unknown')),
  verdict text not null check (verdict in ('resolved','escalated','unresolved','abandoned','unknown')),
  reason text not null,
  foreign key (conversation_id,organization_id) references public.conversations(id,organization_id) on delete cascade
);
create index conversation_review_time on public.conversation_reviews(organization_id,conversation_id,reviewed_at desc);
alter table public.conversation_reviews enable row level security;
revoke all on public.conversation_reviews from public,anon,authenticated,service_role;
grant select on public.conversation_reviews to authenticated;
create policy review_managers on public.conversation_reviews for select to authenticated
  using (public.is_org_admin(organization_id));

-- A deterministic check with no table access. The exported regression uses
-- only enum values and a boolean, never a live booking ID or customer payload.
create function public.booking_check(p_status text,p_verified boolean,p_slot text)
returns text language sql immutable set search_path='' as $$
  select case
    when p_status='uncertain' then 'unknown_result'
    when p_status='failed' then 'action_failed'
    when p_status is distinct from 'executed' then 'not_executed'
    when p_verified is not true then 'missing_verification'
    when p_slot is null then 'missing_slot'
    when p_slot<>'booked' then 'slot_unconfirmed'
    else 'verified' end;
$$;
revoke all on function public.booking_check(text,boolean,text) from public,anon;
grant execute on function public.booking_check(text,boolean,text) to authenticated;

-- Use one rule for aggregate counts and individual reviews. A specific ID can
-- include an internal trial or an older conversation outside the report window.
create function public.workspace_outcomes(p_org uuid,p_days integer,p_conversation uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  as_of_time timestamptz := statement_timestamp();
  since_time timestamptz;
  result jsonb;
begin
  if public.is_org_admin(p_org) is not true then raise exception 'Manager required' using errcode='42501'; end if;
  if p_days is null or p_days not in (7,30,90) then raise exception 'Invalid period' using errcode='22023'; end if;
  since_time := ((as_of_time at time zone 'Asia/Kolkata')::date - (p_days-1))::timestamp at time zone 'Asia/Kolkata';
  with sessions as materialized (
    select id,status from public.conversations where organization_id=p_org and
      ((p_conversation is null and channel in ('web','phone') and started_at between since_time and as_of_time)
        or id=p_conversation)
  ), receipts as (
    select a.conversation_id,a.id,a.updated_at,a.status::text as status,
      (a.execution_result @> '{"verified":true}'::jsonb) is true as verified,b.state as slot,
      case when a.tool_name='book_calendar_slot' then public.booking_check(
        a.status::text, (a.execution_result @> '{"verified":true}'::jsonb) is true, b.state) end as diagnosis
    from sessions s join public.brain_actions a on a.conversation_id=s.id and a.organization_id=p_org
      left join public.calendar_bookings b on b.action_key=a.idempotency_key and b.organization_id=p_org
  ), actions as (
    select conversation_id,
      bool_or(diagnosis is not null) attempted,
      bool_or(diagnosis<>'verified') unverified,
      bool_or(status<>'executed' or not verified) incomplete,
      (jsonb_agg(jsonb_build_object('status',status,'verified',verified,'slot',slot,'expected',diagnosis)
         order by updated_at desc,id) filter (where p_conversation is not null and diagnosis<>'verified'))->0 as fixture
    from receipts group by conversation_id
  ), evidence as (
    select s.id,a.fixture, case
      when a.unverified then 'booking_unverified'
      when exists(select 1 from public.handoffs h where h.conversation_id=s.id and h.organization_id=p_org) then 'handoff'
      when a.incomplete then 'action_incomplete'
      when a.attempted then 'booking_verified'
      when s.status='closed' and not exists(select 1 from public.messages m
        where m.conversation_id=s.id and m.organization_id=p_org and m.role='user') then 'no_customer_message'
      else 'no_receipt' end reason
    from sessions s left join actions a on a.conversation_id=s.id
  ), scored as (
    select reason,fixture, case reason
      when 'booking_verified' then 'resolved'
      when 'handoff' then 'escalated'
      when 'no_customer_message' then 'abandoned'
      when 'no_receipt' then 'unknown'
      else 'unresolved' end verdict
    from evidence
  )
  select case when p_conversation is null then jsonb_build_object(
    'total',count(*),'resolved',count(*) filter(where verdict='resolved'),
    'escalated',count(*) filter(where verdict='escalated'),
    'unresolved',count(*) filter(where verdict='unresolved'),
    'abandoned',count(*) filter(where verdict='abandoned'),
    'unknown',count(*) filter(where verdict='unknown'))
    else (select to_jsonb(x) from scored x) end into result from scored;
  return result;
end;
$$;

create function public.review_outcome(p_org uuid,p_id uuid,p_sentiment text)
returns void language plpgsql security definer set search_path='' as $$
declare assessment jsonb;
begin
  if p_id is null then raise exception 'Conversation required' using errcode='22023'; end if;
  assessment := public.workspace_outcomes(p_org,7,p_id);
  if assessment is null then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  insert into public.conversation_reviews(organization_id,conversation_id,sentiment,verdict,reason)
    values(p_org,p_id,p_sentiment,assessment->>'verdict',assessment->>'reason');
end;
$$;
revoke all on function public.workspace_outcomes(uuid,integer,uuid),public.review_outcome(uuid,uuid,text)
  from public,anon;
grant execute on function public.workspace_outcomes(uuid,integer,uuid),public.review_outcome(uuid,uuid,text)
  to authenticated;

create function public.launch_readiness_workflows() returns boolean language sql stable set search_path='' as $$
  select public.launch_readiness_profiles_facts()
    and (select count(*)=5 from pg_catalog.pg_class where relnamespace='public'::regnamespace
         and relname in ('intake_keys','intake_requests','intake_tasks','intake_events','conversation_reviews') and relrowsecurity)
    and exists(select 1 from pg_catalog.pg_trigger where tgenabled in ('O','A')
        and tgrelid='public.campaign_leads'::regclass and tgname='cancel_opted_out_reviews')
    and to_regprocedure('public.set_intake_key(uuid,uuid,text)') is not null
    and to_regprocedure('public.finish_intake_task(uuid,uuid)') is not null
    and to_regprocedure('public.intake_request(uuid,text,jsonb,uuid)') is not null
    and to_regprocedure('public.booking_check(text,boolean,text)') is not null
    and to_regprocedure('public.workspace_outcomes(uuid,integer,uuid)') is not null
    and to_regprocedure('public.review_outcome(uuid,uuid,text)') is not null
    and not has_function_privilege('authenticated','public.intake_request(uuid,text,jsonb,uuid)','EXECUTE')
    and not has_table_privilege('authenticated','public.intake_keys','SELECT');
$$;
revoke all on function public.launch_readiness_workflows() from public,anon,authenticated;
grant execute on function public.launch_readiness_workflows() to service_role;

-- ============================================================
-- 20261214030000_operations_trials.sql
-- ============================================================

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

-- ============================================================
-- 20261214031000_fact_sources.sql
-- ============================================================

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

-- ============================================================
-- 20261214032000_callback_suppression.sql
-- ============================================================

-- One last check after reservation, immediately before the external request.
-- Do not store the supplied lookup digest or raw phone in the attempts table.
alter table public.phone_outbound_attempts
 add column screened_at timestamptz,
 add column suppressed_at timestamptz;
grant select (suppressed_at) on public.phone_outbound_attempts to authenticated;

create function public.screen_requested_callback(p_id uuid,p_org uuid,p_employee uuid,p_actor uuid,p_digest text,p_lookup text)
returns text language plpgsql security definer set search_path='' as $$
begin
 if (p_lookup ~ '^[a-f0-9]{64}$') is not true then return 'unavailable'; end if;
 perform 1 from public.phone_outbound_attempts
 where id=p_id and organization_id=p_org and employee_id=p_employee and approved_by=p_actor
 and recipient_digest=p_digest and state='sending' and screened_at is null for update;
 if not found then return 'unavailable'; end if;
 if not exists(select 1 from public.memberships where organization_id=p_org and user_id=p_actor and role in ('owner','admin'))
 or not exists(select 1 from public.ai_employees where organization_id=p_org and id=p_employee and status='active')
 then
  update public.phone_outbound_attempts set state='rejected',screened_at=clock_timestamp() where id=p_id;
  return 'unavailable';
 end if;
 if exists(select 1 from public.campaign_leads l where l.organization_id=p_org and l.opted_out_at is not null
    and encode(sha256(convert_to(p_org::text||'/'||l.phone,'UTF8')),'hex')=p_lookup)
 then
  update public.phone_outbound_attempts set state='rejected',screened_at=now(),suppressed_at=now() where id=p_id;
  return 'suppressed';
 end if;
 update public.phone_outbound_attempts set screened_at=clock_timestamp() where id=p_id;
 return 'permitted';
end;
$$;
revoke all on function public.screen_requested_callback(uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.screen_requested_callback(uuid,uuid,uuid,uuid,text,text) to service_role;

create function public.launch_readiness_callbacks() returns boolean language sql stable set search_path='' as $$
 select public.launch_readiness_sources()
   and (select count(*)=2 from pg_attribute where attrelid='public.phone_outbound_attempts'::regclass
    and not attisdropped and attname in ('screened_at','suppressed_at'))
   and has_function_privilege('service_role','public.screen_requested_callback(uuid,uuid,uuid,uuid,text,text)','EXECUTE')
   and not has_function_privilege('authenticated','public.screen_requested_callback(uuid,uuid,uuid,uuid,text,text)','EXECUTE');
$$;
revoke all on function public.launch_readiness_callbacks() from public,anon,authenticated;
grant execute on function public.launch_readiness_callbacks() to service_role;

-- ============================================================
-- 20261214033000_callback_progress.sql
-- ============================================================

-- Acceptance binds a carrier leg. Only a ringing event establishes a first ring.
-- Leave historical attempts unknown, as prior clients inferred ringing from HTTP.
alter table public.phone_outbound_attempts add column first_ring_at timestamptz;
grant select (screened_at,first_ring_at) on public.phone_outbound_attempts to authenticated;

create function public.record_callback_progress(
  p_id uuid,p_org uuid,p_employee uuid,p_digest text,p_leg text,p_status text,p_at timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_at is null or p_leg is null or p_status is null then return false; end if;
  if p_status in ('accepted','connecting') then
    update public.phone_outbound_attempts set state='accepted',leg_id=p_leg
      where id=p_id and organization_id=p_org and employee_id=p_employee and recipient_digest=p_digest
        and state in ('sending','uncertain','accepted') and (leg_id is null or leg_id=p_leg);
    return found;
  end if;
  if public.record_outbound_phone(p_id,p_org,p_employee,p_digest,'accepted',p_leg,p_status,p_at) is not true
    then return false; end if;
  if p_status='ringing' then
    update public.phone_outbound_attempts set first_ring_at=least(first_ring_at,p_at)
      where id=p_id and organization_id=p_org and leg_id=p_leg;
  end if;
  return true;
end;
$$;
revoke all on function public.record_callback_progress(uuid,uuid,uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.record_callback_progress(uuid,uuid,uuid,text,text,text,timestamptz) to service_role;

create function public.launch_readiness_progress() returns boolean language sql stable set search_path='' as $$
 select public.launch_readiness_callbacks()
   and exists(select 1 from pg_attribute where attrelid='public.phone_outbound_attempts'::regclass
    and not attisdropped and attname='first_ring_at')
   and has_function_privilege('service_role','public.record_callback_progress(uuid,uuid,uuid,text,text,text,timestamptz)','EXECUTE')
   and not has_function_privilege('authenticated','public.record_callback_progress(uuid,uuid,uuid,text,text,text,timestamptz)','EXECUTE');
$$;
revoke all on function public.launch_readiness_progress() from public,anon,authenticated;
grant execute on function public.launch_readiness_progress() to service_role;

-- ============================================================
-- 20261223100000_team_management_and_cleanup.sql
-- ============================================================

-- A30 (team invitations, role changes, last-owner guard),
-- A38 (remove duplicate non-unique knowledge chunk index),
-- A31 (allow PDF provenance in reviewed_facts).

-- ---------------------------------------------------------------------------
-- A38: Drop redundant non-unique index on knowledge_chunks
-- knowledge_chunks_document_index_unique already enforces & indexes (document_id, chunk_index).
-- ---------------------------------------------------------------------------
drop index if exists public.knowledge_chunks_document_idx;

-- ---------------------------------------------------------------------------
-- A31: Extend reviewed_facts provenance to include uploaded PDF sources
-- ---------------------------------------------------------------------------
do $$
declare
  c_name text;
begin
  select con.conname into c_name
  from pg_catalog.pg_constraint con
  where con.conrelid = 'public.reviewed_facts'::regclass
    and con.contype = 'c'
    and pg_get_constraintdef(con.oid) like '%source_kind%'
    and pg_get_constraintdef(con.oid) not like '%source_digest%';
  if c_name is not null then
    execute format('alter table public.reviewed_facts drop constraint %I', c_name);
  end if;
end;
$$;

alter table public.reviewed_facts
  add constraint reviewed_facts_source_kind_check
  check (source_kind in ('text', 'image', 'voice', 'website', 'pdf'));

create or replace function public.propose_source_facts(
  p_org uuid,
  p_items text[],
  p_kind text,
  p_digest text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ids uuid[];
begin
  if public.is_org_admin(p_org) is not true then
    raise exception 'Manager required' using errcode = '42501';
  end if;
  if (p_kind in ('image', 'voice', 'website', 'pdf') and p_digest ~ '^[0-9a-f]{64}$') is not true then
    raise exception 'Invalid source' using errcode = '23514';
  end if;
  select array_agg(id) into ids from public.propose_facts(p_org, p_items) as id;
  update public.reviewed_facts
  set source_kind = p_kind,
      source_digest = p_digest
  where organization_id = p_org
    and id = any(ids);
end;
$$;

revoke all on function public.propose_source_facts(uuid, text[], text, text) from public, anon;
grant execute on function public.propose_source_facts(uuid, text[], text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- A30: Last-owner protection & membership mutation RPCs
-- Direct UPDATE/DELETE on public.memberships remains revoked from anon/authenticated;
-- all role/member changes go through these serialized SECURITY DEFINER RPCs.
-- ---------------------------------------------------------------------------
create or replace function public.assert_organization_keeps_owner(
  p_org uuid,
  p_excluding_user uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 4099));

  if not exists (
    select 1
    from public.memberships m
    where m.organization_id = p_org
      and m.user_id <> p_excluding_user
      and m.role = 'owner'
  ) then
    raise exception 'Workspace must keep at least one owner' using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.assert_organization_keeps_owner(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- A30: Organization invitations table, RLS and owner-only workflows
-- ---------------------------------------------------------------------------
create table if not exists public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  email text not null,
  role public.org_role not null,
  token_hash text not null unique,
  status text not null default 'pending',
  invited_by uuid not null references auth.users (id) on delete restrict,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,

  constraint organization_invitations_email_check
    check (char_length(btrim(email)) between 3 and 320 and position('@' in btrim(email)) > 1),
  constraint organization_invitations_role_check
    check (role in ('admin', 'member')),
  constraint organization_invitations_token_hash_check
    check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint organization_invitations_status_check
    check (status in ('pending', 'accepted', 'revoked', 'expired'))
);

create unique index if not exists organization_invitations_pending_email_idx
  on public.organization_invitations (organization_id, lower(email))
  where status = 'pending';

create index if not exists organization_invitations_org_created_idx
  on public.organization_invitations (organization_id, created_at desc);

alter table public.organization_invitations enable row level security;
revoke all on table public.organization_invitations from public, anon, authenticated, service_role;
grant select on table public.organization_invitations to authenticated;
grant select, insert, update, delete on table public.organization_invitations to service_role;

create policy organization_invitations_select_owners
on public.organization_invitations
for select
to authenticated
using (public.has_org_role(organization_id, array['owner']::public.org_role[]));

create or replace function public.create_organization_invitation(
  p_org uuid,
  p_email text,
  p_role public.org_role,
  p_token_hash text,
  p_expires_in_hours integer default 168
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_hours integer := least(greatest(coalesce(p_expires_in_hours, 168), 1), 720);
  v_id uuid;
begin
  if v_actor is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if public.has_org_role(p_org, array['owner']::public.org_role[]) is not true then
    raise exception 'Only workspace owners can send invitations' using errcode = '42501';
  end if;

  if p_role not in ('admin', 'member') then
    raise exception 'Invitations may grant admin or member role only' using errcode = '23514';
  end if;

  if char_length(v_email) not between 3 and 320 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid email address' using errcode = '23514';
  end if;

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invitation token hash' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 4099));

  if exists (
    select 1
    from public.memberships m
    join auth.users u on u.id = m.user_id
    where m.organization_id = p_org
      and lower(coalesce(u.email::text, '')) = v_email
  ) then
    raise exception 'This user is already a workspace member' using errcode = '23505';
  end if;

  -- Mark any lapsed pending invitation for this address expired before re-issuing.
  update public.organization_invitations
  set status = 'expired'
  where organization_id = p_org
    and lower(email) = v_email
    and status = 'pending'
    and expires_at <= now();

  insert into public.organization_invitations (
    organization_id, email, role, token_hash, invited_by, expires_at
  )
  values (
    p_org, v_email, p_role, p_token_hash, v_actor, now() + make_interval(hours => v_hours)
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.revoke_organization_invitation(
  p_org uuid,
  p_invite uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if public.has_org_role(p_org, array['owner']::public.org_role[]) is not true then
    raise exception 'Only workspace owners can revoke invitations' using errcode = '42501';
  end if;

  update public.organization_invitations
  set status = 'revoked',
      revoked_at = now(),
      revoked_by = v_actor
  where id = p_invite
    and organization_id = p_org
    and status = 'pending';

  if not found then
    raise exception 'Pending invitation unavailable' using errcode = '40001';
  end if;
end;
$$;

create or replace function public.accept_organization_invitation(
  p_token_hash text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_user_email text;
  v_invite public.organization_invitations%rowtype;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invitation token' using errcode = '23514';
  end if;

  select lower(btrim(coalesce(u.email::text, '')))
  into v_user_email
  from auth.users u
  where u.id = v_user;

  select *
  into v_invite
  from public.organization_invitations i
  where i.token_hash = p_token_hash
  for update;

  if not found then
    raise exception 'Invitation not found' using errcode = '40001';
  end if;

  if v_invite.status = 'pending' and v_invite.expires_at <= now() then
    update public.organization_invitations
    set status = 'expired'
    where id = v_invite.id;
    raise exception 'Invitation has expired' using errcode = '22023';
  end if;

  if v_invite.status <> 'pending' then
    raise exception 'Invitation is no longer active' using errcode = '40001';
  end if;

  if v_user_email is null or v_user_email <> lower(v_invite.email) then
    raise exception 'Invitation belongs to a different email address' using errcode = '42501';
  end if;

  update public.organization_invitations
  set status = 'accepted',
      accepted_at = now(),
      accepted_by = v_user
  where id = v_invite.id
    and status = 'pending';

  insert into public.memberships (organization_id, user_id, role)
  values (v_invite.organization_id, v_user, v_invite.role)
  on conflict (organization_id, user_id) do nothing;

  return v_invite.organization_id;
end;
$$;

create or replace function public.update_organization_member_role(
  p_org uuid,
  p_user uuid,
  p_role public.org_role
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_role public.org_role;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if public.has_org_role(p_org, array['owner']::public.org_role[]) is not true then
    raise exception 'Only workspace owners can change member roles' using errcode = '42501';
  end if;

  if p_role is null then
    raise exception 'Role is required' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 4099));

  select role into v_current_role
  from public.memberships
  where organization_id = p_org
    and user_id = p_user
  for update;

  if not found then
    raise exception 'Member not found' using errcode = '40001';
  end if;

  if v_current_role = 'owner' and p_role <> 'owner' then
    perform public.assert_organization_keeps_owner(p_org, p_user);
  end if;

  update public.memberships
  set role = p_role
  where organization_id = p_org
    and user_id = p_user;
end;
$$;

create or replace function public.remove_organization_member(
  p_org uuid,
  p_user uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_role public.org_role;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  if public.has_org_role(p_org, array['owner']::public.org_role[]) is not true then
    raise exception 'Only workspace owners can remove members' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 4099));

  select role into v_current_role
  from public.memberships
  where organization_id = p_org
    and user_id = p_user
  for update;

  if not found then
    raise exception 'Member not found' using errcode = '40001';
  end if;

  if v_current_role = 'owner' then
    perform public.assert_organization_keeps_owner(p_org, p_user);
  end if;

  delete from public.memberships
  where organization_id = p_org
    and user_id = p_user;
end;
$$;

revoke all on function
  public.create_organization_invitation(uuid, text, public.org_role, text, integer),
  public.revoke_organization_invitation(uuid, uuid),
  public.accept_organization_invitation(text),
  public.update_organization_member_role(uuid, uuid, public.org_role),
  public.remove_organization_member(uuid, uuid)
from public, anon;

grant execute on function
  public.create_organization_invitation(uuid, text, public.org_role, text, integer),
  public.revoke_organization_invitation(uuid, uuid),
  public.accept_organization_invitation(text),
  public.update_organization_member_role(uuid, uuid, public.org_role),
  public.remove_organization_member(uuid, uuid)
to authenticated;

create or replace function public.launch_readiness_team_review() returns boolean
language sql stable set search_path = '' as $$
  select public.launch_readiness_progress()
    and to_regclass('public.knowledge_chunks_document_idx') is null
    and to_regclass('public.organization_invitations') is not null
    and exists (
      select 1 from pg_catalog.pg_class
      where relnamespace = 'public'::regnamespace
        and relname = 'organization_invitations'
        and relrowsecurity
    )
    and exists (
      select 1 from pg_catalog.pg_proc
      where pronamespace = 'public'::regnamespace
        and proname = 'assert_organization_keeps_owner'
    )
    and exists (
      select 1 from pg_catalog.pg_constraint
      where conrelid = 'public.reviewed_facts'::regclass
        and conname = 'reviewed_facts_source_kind_check'
        and pg_get_constraintdef(oid) like '%pdf%'
    )
    and has_function_privilege('authenticated', 'public.create_organization_invitation(uuid,text,public.org_role,text,integer)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.create_organization_invitation(uuid,text,public.org_role,text,integer)', 'EXECUTE');
$$;

revoke all on function public.launch_readiness_team_review() from public, anon, authenticated;
grant execute on function public.launch_readiness_team_review() to service_role;

commit;
