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
