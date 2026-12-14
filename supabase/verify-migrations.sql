-- Which migrations are live in this database?
--
-- Read-only. It changes nothing: it looks in the system catalogue for the
-- tables and functions each migration creates and prints one row per
-- migration with a status of ok or MISSING.
--
-- Paste into Supabase -> SQL Editor -> New query, press Ctrl+Enter.
-- Expected result: 16 rows, every status = ok.
-- Then press Ctrl+S to save it, and it appears in the Private list on the left.

with expected(version, name, tables, functions) as (values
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
    ('20261128100000', 'phone_turn_completion', '{}', '{finish_phone_turn}')
),
tbl as (
  select e.version, count(i.table_name) as found, cardinality(e.tables::text[]) as expected
  from expected e
  left join information_schema.tables i
    on i.table_schema = 'public' and i.table_type = 'BASE TABLE' and i.table_name = any(e.tables::text[])
  group by e.version, e.tables
),
fn as (
  select e.version, count(p.proname) as found, cardinality(e.functions::text[]) as expected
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
       case when t.found = t.expected and f.found = f.expected then 'ok' else 'MISSING' end as status
from expected e
join tbl t using (version)
join fn f using (version)
order by e.version;
