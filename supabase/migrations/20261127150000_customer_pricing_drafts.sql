create table public.workspace_pricing_drafts (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  chat_input_paise bigint check (chat_input_paise >= 0),
  chat_output_paise bigint check (chat_output_paise >= 0),
  embedding_paise bigint check (embedding_paise >= 0),
  call_minute_paise bigint check (call_minute_paise >= 0),
  revision integer not null default 1 check (revision > 0),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.workspace_pricing_drafts enable row level security;
revoke all on public.workspace_pricing_drafts from public, anon, authenticated, service_role;

create function public.workspace_pricing_draft(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Pricing drafts require a workspace owner' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'revision', d.revision, 'chat_input_paise', d.chat_input_paise::text,
    'chat_output_paise', d.chat_output_paise::text, 'embedding_paise', d.embedding_paise::text,
    'call_minute_paise', d.call_minute_paise::text
  ) from public.workspace_pricing_drafts d where d.organization_id = p_org);
end;
$$;

create function public.save_workspace_pricing_draft(
  p_org uuid, p_revision integer, p_chat_input_paise bigint, p_chat_output_paise bigint,
  p_embedding_paise bigint, p_call_minute_paise bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Pricing drafts require a workspace owner' using errcode = '42501';
  end if;

  if p_revision = 0 then
    insert into public.workspace_pricing_drafts
      (organization_id, chat_input_paise, chat_output_paise, embedding_paise, call_minute_paise, updated_by)
    values (p_org, p_chat_input_paise, p_chat_output_paise, p_embedding_paise, p_call_minute_paise, auth.uid())
    on conflict (organization_id) do nothing;
  else
    update public.workspace_pricing_drafts
    set chat_input_paise = p_chat_input_paise, chat_output_paise = p_chat_output_paise,
        embedding_paise = p_embedding_paise, call_minute_paise = p_call_minute_paise,
        revision = revision + 1, updated_by = auth.uid(), updated_at = now()
    where organization_id = p_org and revision = p_revision;
  end if;
  return found;
end;
$$;

revoke all on function public.workspace_pricing_draft(uuid),
  public.save_workspace_pricing_draft(uuid, integer, bigint, bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function public.workspace_pricing_draft(uuid),
  public.save_workspace_pricing_draft(uuid, integer, bigint, bigint, bigint, bigint) to authenticated;
