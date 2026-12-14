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
