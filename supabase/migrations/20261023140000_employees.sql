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
