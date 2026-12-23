-- Which migrations are live in this database?
--
-- Read-only. It changes nothing: it looks in the system catalogue for the
-- tables and functions each migration creates and prints one row per
-- migration with a status of ok or MISSING.
--
-- Paste into Supabase -> SQL Editor -> New query, press Ctrl+Enter.
-- Presence checks alone cannot detect an outdated function body.
-- Expected result: 39 rows, every status = ok.
-- Then press Ctrl+S to save it, and it appears in the Private list on the left.

with expected(version, name, tables, functions) as (values
    ('20261023120000', 'foundation', '{organizations,memberships}', '{set_updated_at,is_org_member,has_org_role,create_organization,list_org_members,health_check}'),
    ('20261023140000', 'employees', '{ai_employees}', '{is_org_admin,enforce_employee_lifecycle}'),
    ('20261023150000', 'knowledge', '{knowledge_documents,knowledge_chunks,employee_knowledge_scopes}', '{match_employee_knowledge,match_public_employee_knowledge,match_employee_knowledge_service}'),
    ('20261023160000', 'brain', '{employee_sessions,conversations,messages,brain_actions,handoffs,audit_events}', '{enforce_brain_action_transition,prevent_audit_mutation,claim_brain_action,confirm_and_claim_brain_action,complete_brain_action,fail_brain_action,mark_brain_action_uncertain}'),
    ('20261023170000', 'public_chat', '{rate_limit_windows}', '{consume_rate_limit,prune_rate_limit_windows}'),
    ('20261123140000', 'follow_up_inbox', '{}', '{}'),
    ('20261125090000', 'phone_calls', '{phone_calls}', '{record_phone_call_event}'),
    ('20261125100000', 'phone_leg_outcomes', '{}', '{record_phone_call_event}'),
    ('20261125110000', 'phone_conversations', '{phone_turn_cursors}', '{begin_inbound_phone_turn,finish_inbound_phone_turn,close_phone_conversation}'),
    ('20261125120000', 'inbound_audio_start', '{}', '{transition_inbound_audio}'),
    ('20261126100000', 'outbound_callbacks', '{phone_outbound_attempts}', '{reserve_outbound_phone,record_outbound_phone,begin_phone_turn,finish_phone_turn,claim_phone_hangup,transition_phone_audio}'),
    ('20261126110000', 'whatsapp_followups', '{whatsapp_followups,whatsapp_received}', '{reserve_whatsapp_followup,finish_whatsapp_followup,record_whatsapp_reply}'),
    ('20261126120000', 'calendar_bookings', '{calendar_bookings}', '{calendar_slot_clear,reserve_calendar_booking,finish_calendar_booking}'),
    ('20261127100000', 'leads_and_campaigns', '{campaign_leads,call_campaigns,call_campaign_recipients}', '{create_campaign_lead,update_campaign_lead,create_call_campaign,transition_call_campaign}'),
    ('20261127110000', 'workspace_analytics', '{}', '{workspace_analytics}'),
    ('20261127120000', 'provider_usage', '{provider_usage_events}', '{workspace_provider_usage}'),
    ('20261127130000', 'provider_reconciliation', '{}', '{provider_usage_reconciliation_sample}'),
    ('20261127140000', 'provider_cost_review', '{provider_cost_settlements}', '{match_provider_cost_ids,import_provider_costs,workspace_provider_cost_review}'),
    ('20261127150000', 'customer_pricing_drafts', '{workspace_pricing_drafts}', '{workspace_pricing_draft,save_workspace_pricing_draft}'),
    ('20261127160000', 'invoice_preparation', '{workspace_approved_prices,workspace_invoice_drafts}', '{approve_workspace_invoice_prices,prepare_workspace_invoice_draft,workspace_invoice_preparation,workspace_invoice_draft}'),
    ('20261127170000', 'launch_readiness', '{}', '{launch_readiness}'),
    ('20261128100000', 'phone_turn_completion', '{}', '{finish_phone_turn}'),
    ('20261212090000', 'public_chat_turns', '{public_chat_turns}', '{reserve_chat_turn,count_chat_confirmation}'),
    ('20261212110000', 'knowledge_recovery', '{knowledge_index_batches}', '{claim_knowledge_index,stage_knowledge_batch,finish_knowledge_index,abort_knowledge_index,rank_employee_knowledge,match_employee_knowledge,match_public_employee_knowledge,match_employee_knowledge_service}'),
    ('20261212120000', 'verified_brain_effects', '{}', '{record_verified_brain_effect}'),
    ('20261212130000', 'employee_integrity', '{}', '{save_employee_configuration}'),
    ('20261212140000', 'recovery_readiness', '{}', '{launch_readiness_20261212}'),
    ('20261213090000', 'phone_recovery', '{}', '{begin_phone_turn,phone_hangup_outcome,launch_readiness_20261213}'),
    ('20261213120000', 'knowledge_query_words', '{}', '{rank_employee_knowledge}'),
    ('20261213143000', 'employee_brief', '{}', '{valid_employee_fields,save_employee_configuration,launch_readiness_employee_brief}'),
    ('20261213164500', 'employee_revisions', '{employee_revisions}', '{employee_profile,capture_employee_revision,pin_employee_revision,stage_employee_profile,release_employee_profile}'),
    ('20261213165000', 'reviewed_facts', '{reviewed_facts}', '{propose_facts,review_fact,rank_employee_knowledge,launch_readiness_profiles_facts}'),
    ('20261213165500', 'lead_intake', '{intake_keys,intake_requests,intake_tasks,intake_events}', '{set_intake_key,finish_intake_task,cancel_opted_out_reviews,intake_request}'),
    ('20261213170000', 'outcome_reviews', '{conversation_reviews}', '{booking_check,workspace_outcomes,review_outcome,launch_readiness_workflows}'),
    ('20261214030000', 'operations_trials', '{operations_trials}', '{operations_read,operations_commit,launch_readiness_operations}'),
    ('20261214031000', 'fact_sources', '{}', '{propose_source_facts,launch_readiness_sources}'),
    ('20261214032000', 'callback_suppression', '{}', '{screen_requested_callback,launch_readiness_callbacks}'),
    ('20261214033000', 'callback_progress', '{}', '{record_callback_progress,launch_readiness_progress}'),
    ('20261223100000', 'team_management_and_cleanup', '{organization_invitations}', '{assert_organization_keeps_owner,create_organization_invitation,revoke_organization_invitation,accept_organization_invitation,update_organization_member_role,remove_organization_member,propose_source_facts,launch_readiness_team_review}')
),
tbl as (
  select e.version, count(i.table_name) as found, cardinality(e.tables::text[]) as expected
  from expected e
  left join information_schema.tables i
    on i.table_schema = 'public' and i.table_type = 'BASE TABLE' and i.table_name = any(e.tables::text[])
  group by e.version, e.tables
),
fn as (
  select e.version, count(distinct p.proname) as found, cardinality(e.functions::text[]) as expected
  from expected e
  left join pg_proc p
    on p.proname = any(e.functions::text[]) and p.pronamespace = 'public'::regnamespace
  group by e.version, e.functions
)
select e.version,
       e.name as migration,
       t.found as tables_found,
       t.expected as tables_expected,
       f.found as functions_found,
       f.expected as functions_expected,
       case when t.found = t.expected and f.found = f.expected and (e.name<>'follow_up_inbox' or
            (select count(*) from pg_attribute where attrelid=to_regclass('public.handoffs')
             and not attisdropped and attname in ('assigned_to','updated_at'))=2)
            then 'ok' else 'MISSING' end as status
from expected e
join tbl t using (version)
join fn f using (version)
order by e.version;
