create table public.workspace_approved_prices (
  organization_id uuid not null references public.organizations(id),
  revision integer not null check (revision > 0),
  rates jsonb not null,
  approved_by uuid not null references auth.users(id),
  approved_at timestamptz not null default now(),
  primary key (organization_id, revision)
);

create table public.workspace_invoice_drafts (
  id uuid primary key,
  organization_id uuid not null,
  pricing_revision integer not null,
  recipient text not null check (char_length(btrim(recipient)) between 2 and 120),
  source_reference text not null check (char_length(btrim(source_reference)) between 3 and 120),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  lines jsonb not null,
  subtotal_paise numeric not null check (subtotal_paise >= 0),
  prepared_by uuid not null references auth.users(id),
  prepared_at timestamptz not null default now(),
  foreign key (organization_id, pricing_revision) references public.workspace_approved_prices(organization_id, revision)
);
create index workspace_invoice_drafts_recent on public.workspace_invoice_drafts (organization_id, prepared_at desc, id);
alter table public.workspace_approved_prices enable row level security;
alter table public.workspace_invoice_drafts enable row level security;
revoke all on public.workspace_approved_prices, public.workspace_invoice_drafts from public, anon, authenticated, service_role;

create function public.approve_workspace_invoice_prices(p_org uuid, p_revision integer, p_reviewed boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_draft public.workspace_pricing_drafts%rowtype;
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Invoice preparation requires a workspace owner' using errcode = '42501';
  end if;
  if p_reviewed is distinct from true then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 16));
  select * into v_draft from public.workspace_pricing_drafts where organization_id = p_org and revision = p_revision for share;
  if not found then return false; end if;
  if num_nonnulls(v_draft.chat_input_paise, v_draft.chat_output_paise, v_draft.embedding_paise, v_draft.call_minute_paise) = 0 then return false; end if;
  insert into public.workspace_approved_prices (organization_id, revision, rates, approved_by)
    values (p_org, p_revision, jsonb_build_object(
      'chat_input', v_draft.chat_input_paise::text, 'chat_output', v_draft.chat_output_paise::text,
      'embedding', v_draft.embedding_paise::text, 'call', v_draft.call_minute_paise::text), auth.uid())
    on conflict (organization_id, revision) do nothing;
  return true;
end;
$$;

create function public.prepare_workspace_invoice_draft(
  p_org uuid, p_id uuid, p_revision integer, p_recipient text, p_source text, p_start date, p_end date,
  p_chat_input bigint, p_chat_output bigint, p_embedding bigint, p_call_seconds bigint, p_reviewed boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_prices public.workspace_approved_prices%rowtype;
  v_lines jsonb;
  v_subtotal numeric;
  v_missing integer;
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Invoice preparation requires a workspace owner' using errcode = '42501';
  end if;
  if p_id is null or p_reviewed is distinct from true or p_start is null or p_end is null or p_start > p_end
    or p_end >= (now() at time zone 'Asia/Kolkata')::date
    or num_nonnulls(p_chat_input, p_chat_output, p_embedding, p_call_seconds) <> 4
    or least(p_chat_input, p_chat_output, p_embedding, p_call_seconds) < 0
    or greatest(p_chat_input, p_chat_output, p_embedding, p_call_seconds) = 0 then
    raise exception 'Supply reviewed quantities for a past period' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 16));
  if exists (select 1 from public.workspace_invoice_drafts where id = p_id and organization_id = p_org and prepared_by = auth.uid()) then return p_id; end if;

  select * into v_prices from public.workspace_approved_prices where organization_id = p_org order by revision desc limit 1;
  if not found or v_prices.revision is distinct from p_revision then return null; end if;

  select jsonb_agg(jsonb_build_object('item', item, 'quantity', quantity::text, 'rate_paise', rate::text, 'amount_paise', amount::text) order by ordering),
    sum(amount), (count(*) filter (where rate is null))::integer into v_lines, v_subtotal, v_missing
  from (
    select ordering, item, quantity, (v_prices.rates ->> item)::numeric as rate,
      div(quantity::numeric * (v_prices.rates ->> item)::numeric + divisor / 2, divisor) as amount
    from (values (1,'chat_input',p_chat_input,1000000), (2,'chat_output',p_chat_output,1000000),
      (3,'embedding',p_embedding,1000000), (4,'call',p_call_seconds,60)) lines(ordering,item,quantity,divisor)
    where quantity > 0
  ) calculated;

  if v_missing > 0 then raise exception 'An activity with usage has no approved rate' using errcode = '23514'; end if;
  insert into public.workspace_invoice_drafts (id, organization_id, pricing_revision, recipient, source_reference,
    period_start, period_end, lines, subtotal_paise, prepared_by)
    values (p_id, p_org, p_revision, btrim(p_recipient), btrim(p_source), p_start, p_end, v_lines, v_subtotal, auth.uid())
    on conflict (id) do nothing;
  if not found then return null; end if;
  return p_id;
end;
$$;

create function public.workspace_invoice_preparation(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Invoice preparation requires a workspace owner' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'approved', (select jsonb_build_object('revision', r.revision, 'rates', r.rates)
      from public.workspace_approved_prices r where r.organization_id = p_org order by r.revision desc limit 1),
    'drafts', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'recipient', d.recipient,
      'period_start', d.period_start, 'period_end', d.period_end, 'subtotal_paise', d.subtotal_paise::text)
      order by d.prepared_at desc, d.id), '[]'::jsonb) from (
        select * from public.workspace_invoice_drafts where organization_id = p_org order by prepared_at desc, id limit 30
      ) d));
end;
$$;

create function public.workspace_invoice_draft(p_org uuid, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Invoice preparation requires a workspace owner' using errcode = '42501';
  end if;
  return (select jsonb_build_object('id', d.id, 'recipient', d.recipient, 'source_reference', d.source_reference,
    'period_start', d.period_start, 'period_end', d.period_end, 'pricing_revision', d.pricing_revision,
    'lines', d.lines, 'subtotal_paise', d.subtotal_paise::text)
    from public.workspace_invoice_drafts d where d.organization_id = p_org and d.id = p_id);
end;
$$;

revoke all on function public.approve_workspace_invoice_prices(uuid, integer, boolean),
  public.prepare_workspace_invoice_draft(uuid, uuid, integer, text, text, date, date, bigint, bigint, bigint, bigint, boolean),
  public.workspace_invoice_preparation(uuid), public.workspace_invoice_draft(uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_workspace_invoice_prices(uuid, integer, boolean),
  public.prepare_workspace_invoice_draft(uuid, uuid, integer, text, text, date, date, bigint, bigint, bigint, bigint, boolean),
  public.workspace_invoice_preparation(uuid), public.workspace_invoice_draft(uuid, uuid) to authenticated;
