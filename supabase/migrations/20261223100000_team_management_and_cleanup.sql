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
