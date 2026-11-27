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
