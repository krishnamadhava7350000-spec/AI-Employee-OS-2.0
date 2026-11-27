-- Keep the service-only readiness probe aligned with the launch schema.
create function public.launch_readiness() returns boolean
  language sql stable set search_path = '' as $$
  select not exists (
    select 1
    from unnest(array[
      'public.organizations', 'public.memberships', 'public.ai_employees',
      'public.knowledge_documents', 'public.knowledge_chunks',
      'public.employee_sessions', 'public.conversations', 'public.messages',
      'public.brain_actions', 'public.handoffs', 'public.audit_events', 'public.rate_limit_windows',
      'public.phone_calls', 'public.phone_outbound_attempts', 'public.whatsapp_followups',
      'public.calendar_bookings', 'public.campaign_leads', 'public.call_campaigns',
      'public.provider_usage_events', 'public.provider_cost_settlements', 'public.workspace_invoice_drafts'
    ]) as required_table(name)
    where to_regclass(name) is null
  );
$$;
revoke all on function public.launch_readiness() from public, anon, authenticated;
grant execute on function public.launch_readiness() to service_role;
