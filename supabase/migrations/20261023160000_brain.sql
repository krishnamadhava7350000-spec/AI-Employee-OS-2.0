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
