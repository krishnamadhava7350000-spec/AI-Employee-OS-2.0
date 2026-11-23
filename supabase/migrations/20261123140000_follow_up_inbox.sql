-- Preserve existing requests and allow workspace managers to triage them.
alter table public.handoffs
  add column assigned_to uuid,
  add column updated_at timestamptz not null default now(),
  add constraint handoffs_assignee_membership_fk
    foreign key (organization_id, assigned_to)
    references public.memberships (organization_id, user_id)
    on delete set null (assigned_to);

create trigger handoffs_set_updated_at
before update on public.handoffs
for each row execute function public.set_updated_at();

create policy handoffs_update_managers
on public.handoffs
for update
to authenticated
using (public.is_org_admin(organization_id))
with check (public.is_org_admin(organization_id));

grant update (assigned_to, status) on public.handoffs to authenticated;
