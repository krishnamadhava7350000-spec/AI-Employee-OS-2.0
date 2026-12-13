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
