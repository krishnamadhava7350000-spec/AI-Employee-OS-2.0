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
