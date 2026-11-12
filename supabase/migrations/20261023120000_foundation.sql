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
