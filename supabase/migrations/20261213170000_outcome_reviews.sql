-- Immutable assessment snapshots. A manager records sentiment separately from evidence.
create table public.conversation_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  conversation_id uuid not null,
  reviewed_by uuid not null default auth.uid(),
  reviewed_at timestamptz not null default now(),
  sentiment text not null check (sentiment in ('positive','neutral','negative','unknown')),
  verdict text not null check (verdict in ('resolved','escalated','unresolved','abandoned','unknown')),
  reason text not null,
  foreign key (conversation_id,organization_id) references public.conversations(id,organization_id) on delete cascade
);
create index conversation_review_time on public.conversation_reviews(organization_id,conversation_id,reviewed_at desc);
alter table public.conversation_reviews enable row level security;
revoke all on public.conversation_reviews from public,anon,authenticated,service_role;
grant select on public.conversation_reviews to authenticated;
create policy review_managers on public.conversation_reviews for select to authenticated
  using (public.is_org_admin(organization_id));

-- A deterministic check with no table access. The exported regression uses
-- only enum values and a boolean, never a live booking ID or customer payload.
create function public.booking_check(p_status text,p_verified boolean,p_slot text)
returns text language sql immutable set search_path='' as $$
  select case
    when p_status='uncertain' then 'unknown_result'
    when p_status='failed' then 'action_failed'
    when p_status is distinct from 'executed' then 'not_executed'
    when p_verified is not true then 'missing_verification'
    when p_slot is null then 'missing_slot'
    when p_slot<>'booked' then 'slot_unconfirmed'
    else 'verified' end;
$$;
revoke all on function public.booking_check(text,boolean,text) from public,anon;
grant execute on function public.booking_check(text,boolean,text) to authenticated;

-- Use one rule for aggregate counts and individual reviews. A specific ID can
-- include an internal trial or an older conversation outside the report window.
create function public.workspace_outcomes(p_org uuid,p_days integer,p_conversation uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  as_of_time timestamptz := statement_timestamp();
  since_time timestamptz;
  result jsonb;
begin
  if public.is_org_admin(p_org) is not true then raise exception 'Manager required' using errcode='42501'; end if;
  if p_days is null or p_days not in (7,30,90) then raise exception 'Invalid period' using errcode='22023'; end if;
  since_time := ((as_of_time at time zone 'Asia/Kolkata')::date - (p_days-1))::timestamp at time zone 'Asia/Kolkata';
  with sessions as materialized (
    select id,status from public.conversations where organization_id=p_org and
      ((p_conversation is null and channel in ('web','phone') and started_at between since_time and as_of_time)
        or id=p_conversation)
  ), receipts as (
    select a.conversation_id,a.id,a.updated_at,a.status::text as status,
      (a.execution_result @> '{"verified":true}'::jsonb) is true as verified,b.state as slot,
      case when a.tool_name='book_calendar_slot' then public.booking_check(
        a.status::text, (a.execution_result @> '{"verified":true}'::jsonb) is true, b.state) end as diagnosis
    from sessions s join public.brain_actions a on a.conversation_id=s.id and a.organization_id=p_org
      left join public.calendar_bookings b on b.action_key=a.idempotency_key and b.organization_id=p_org
  ), actions as (
    select conversation_id,
      bool_or(diagnosis is not null) attempted,
      bool_or(diagnosis<>'verified') unverified,
      bool_or(status<>'executed' or not verified) incomplete,
      (jsonb_agg(jsonb_build_object('status',status,'verified',verified,'slot',slot,'expected',diagnosis)
         order by updated_at desc,id) filter (where p_conversation is not null and diagnosis<>'verified'))->0 as fixture
    from receipts group by conversation_id
  ), evidence as (
    select s.id,a.fixture, case
      when a.unverified then 'booking_unverified'
      when exists(select 1 from public.handoffs h where h.conversation_id=s.id and h.organization_id=p_org) then 'handoff'
      when a.incomplete then 'action_incomplete'
      when a.attempted then 'booking_verified'
      when s.status='closed' and not exists(select 1 from public.messages m
        where m.conversation_id=s.id and m.organization_id=p_org and m.role='user') then 'no_customer_message'
      else 'no_receipt' end reason
    from sessions s left join actions a on a.conversation_id=s.id
  ), scored as (
    select reason,fixture, case reason
      when 'booking_verified' then 'resolved'
      when 'handoff' then 'escalated'
      when 'no_customer_message' then 'abandoned'
      when 'no_receipt' then 'unknown'
      else 'unresolved' end verdict
    from evidence
  )
  select case when p_conversation is null then jsonb_build_object(
    'total',count(*),'resolved',count(*) filter(where verdict='resolved'),
    'escalated',count(*) filter(where verdict='escalated'),
    'unresolved',count(*) filter(where verdict='unresolved'),
    'abandoned',count(*) filter(where verdict='abandoned'),
    'unknown',count(*) filter(where verdict='unknown'))
    else (select to_jsonb(x) from scored x) end into result from scored;
  return result;
end;
$$;

create function public.review_outcome(p_org uuid,p_id uuid,p_sentiment text)
returns void language plpgsql security definer set search_path='' as $$
declare assessment jsonb;
begin
  if p_id is null then raise exception 'Conversation required' using errcode='22023'; end if;
  assessment := public.workspace_outcomes(p_org,7,p_id);
  if assessment is null then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  insert into public.conversation_reviews(organization_id,conversation_id,sentiment,verdict,reason)
    values(p_org,p_id,p_sentiment,assessment->>'verdict',assessment->>'reason');
end;
$$;
revoke all on function public.workspace_outcomes(uuid,integer,uuid),public.review_outcome(uuid,uuid,text)
  from public,anon;
grant execute on function public.workspace_outcomes(uuid,integer,uuid),public.review_outcome(uuid,uuid,text)
  to authenticated;

create function public.launch_readiness_workflows() returns boolean language sql stable set search_path='' as $$
  select public.launch_readiness_profiles_facts()
    and (select count(*)=5 from pg_catalog.pg_class where relnamespace='public'::regnamespace
         and relname in ('intake_keys','intake_requests','intake_tasks','intake_events','conversation_reviews') and relrowsecurity)
    and exists(select 1 from pg_catalog.pg_trigger where tgenabled in ('O','A')
        and tgrelid='public.campaign_leads'::regclass and tgname='cancel_opted_out_reviews')
    and to_regprocedure('public.set_intake_key(uuid,uuid,text)') is not null
    and to_regprocedure('public.finish_intake_task(uuid,uuid)') is not null
    and to_regprocedure('public.intake_request(uuid,text,jsonb,uuid)') is not null
    and to_regprocedure('public.booking_check(text,boolean,text)') is not null
    and to_regprocedure('public.workspace_outcomes(uuid,integer,uuid)') is not null
    and to_regprocedure('public.review_outcome(uuid,uuid,text)') is not null
    and not has_function_privilege('authenticated','public.intake_request(uuid,text,jsonb,uuid)','EXECUTE')
    and not has_table_privilege('authenticated','public.intake_keys','SELECT');
$$;
revoke all on function public.launch_readiness_workflows() from public,anon,authenticated;
grant execute on function public.launch_readiness_workflows() to service_role;
