-- Older installations can pass launch_readiness() without the recovery RPCs.
-- Give this app version its own gate and keep the old gate usable during rollback.
create function public.launch_readiness_20261212() returns boolean
language sql stable set search_path = '' as $$
  select public.launch_readiness()
    and to_regclass('public.public_chat_turns') is not null
    and to_regclass('public.knowledge_index_batches') is not null
    and not exists (
      select 1 from unnest(array[
        'public.reserve_chat_turn(uuid,uuid,uuid,uuid,integer)',
        'public.claim_knowledge_index(uuid,text,public.knowledge_source,jsonb,text,text,text,uuid)',
        'public.stage_knowledge_batch(uuid,uuid,uuid,integer,jsonb)',
        'public.finish_knowledge_index(uuid,uuid,uuid,text,integer)',
        'public.abort_knowledge_index(uuid,uuid,uuid,text)',
        'public.save_employee_configuration(uuid,uuid,timestamptz,jsonb,uuid[])'
      ]) required(signature)
      where to_regprocedure(signature) is null
    )
    and exists (
      select 1 from pg_catalog.pg_proc
      where oid = to_regprocedure('public.finish_phone_turn(uuid,integer,text,boolean)')
        and prosrc like '%end_call = p_end%' and prosrc not like '%p.direction%'
    )
    and exists (
      select 1 from pg_catalog.pg_trigger
      where tgfoid = to_regprocedure('public.count_chat_confirmation()')
        and tgrelid = 'public.brain_actions'::regclass and tgname = 'count_chat_confirmation'
        and tgenabled in ('O','A')
    )
    and (select count(*) = 2 from pg_catalog.pg_trigger
      where tgfoid = to_regprocedure('public.record_verified_brain_effect()')
        and tgenabled in ('O','A')
        and (tgrelid,tgname) in (
          ('public.handoffs'::regclass, 'handoffs_record_verified_effect'),
          ('public.calendar_bookings'::regclass, 'calendar_record_verified_effect')
        ))
    and (select count(*) = 2 from pg_catalog.pg_constraint
      where conrelid = 'public.conversations'::regclass
        and conname in ('conversations_employee_fk','conversations_session_fk')
        and confdeltype = 'a');
$$;

revoke all on function public.launch_readiness_20261212() from public, anon, authenticated;
grant execute on function public.launch_readiness_20261212() to service_role;
