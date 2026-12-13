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
