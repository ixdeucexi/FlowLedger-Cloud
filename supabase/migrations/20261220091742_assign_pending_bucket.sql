-- A bucket assignment is provisional. Only the existing posted review flow
-- can write a purchase or change a bucket's spent amount.
alter table public.pending_plan_matches
  drop constraint pending_plan_matches_target_type_check,
  add constraint pending_plan_matches_target_type_check
    check (target_type in ('bill', 'manual', 'bucket'));

-- Keep the existing member reads and Pro editor bill/manual policies. An
-- older client must not overwrite a live bucket link with its own upsert.
-- New bucket links, changes and removals go through the locked RPC below.
create policy "bucket links require assignment RPC"
  on public.pending_plan_matches as restrictive for update to authenticated
  using (target_type <> 'bucket' or status = 'cancelled')
  with check (target_type <> 'bucket');

create policy "bucket links cannot be directly deleted"
  on public.pending_plan_matches as restrictive for delete to authenticated
  using (target_type <> 'bucket');

-- Use actual amounts, including bank adjustments. A removed or resolved
-- transaction cannot keep a stale reservation alive.
create or replace function private.pending_bucket_total(
  p_household_id uuid, p_budget_id uuid, p_bucket_id text
) returns numeric
language sql volatile security invoker set search_path = ''
as $$
  select coalesce(sum(case when m.status = 'active' then round(-p.amount,2) else round(-t.amount,2) end), 0)
  from public.pending_plan_matches m
  left join public.plaid_transactions p
    on m.status = 'active'
    and p.household_id = m.household_id
    and p.plaid_account_id::text = m.pending_account_id
    and p.plaid_transaction_id = m.pending_plaid_transaction_id
    and p.pending and p.removed_at is null and p.amount < -0.005
  left join public.transactions t
    on m.status = 'ready_review'
    and t.plaid_transaction_id is not null
    and (t.id = m.posted_transaction_id or (m.posted_transaction_id is null and t.plaid_transaction_id = m.posted_plaid_transaction_id))
    and (m.posted_plaid_transaction_id is null or m.posted_plaid_transaction_id = t.plaid_transaction_id)
    and t.household_id = m.household_id
    and t.budget_id is not distinct from m.budget_id
    and t.source = 'plaid' and t.review_status = 'needs_review'
    and t.pending is not true and t.amount < -0.005
    and t.deleted_at is null and t.removed_at is null
  where m.household_id = p_household_id
    and m.budget_id is not distinct from p_budget_id
    and m.target_type = 'bucket' and m.target_id = p_bucket_id
    and m.status in ('active', 'ready_review')
$$;
revoke all on function private.pending_bucket_total(uuid,uuid,text)
  from public, anon, authenticated, service_role;

create or replace function private.assign_pending_bucket(
  p_pending_plaid_transaction_id text,
  p_bucket_id text,
  p_household_id uuid,
  p_budget_id uuid,
  p_pending_amount numeric,
  p_pending_account_id text,
  p_pending_date date,
  p_expected_bucket_id text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  charge public.plaid_transactions%rowtype;
  bucket public.goals%rowtype;
  link public.pending_plan_matches%rowtype;
  held numeric;
  available numeric;
begin
  if actor is null or p_household_id is null or private.is_household_editor(p_household_id) is not true then
    raise exception 'Household edit access is required';
  end if;
  if not exists (
    select 1 from public.household_plans hp
    where hp.household_id = p_household_id and hp.tier = 'pro'
  ) then
    raise exception 'Pending bank matching requires the Pro plan';
  end if;
  if p_budget_id is not null and not exists (
    select 1 from public.budgets b where b.id = p_budget_id and b.household_id = p_household_id
  ) then
    raise exception 'Choose a valid household budget';
  end if;
  if nullif(btrim(p_pending_plaid_transaction_id), '') is null or p_pending_plaid_transaction_id like 'pending-hold:%'
    or nullif(btrim(p_pending_account_id), '') is null then
    raise exception 'Choose a bank charge with transaction details';
  end if;

  -- Same lock order as pending Activity creation. Serialize concurrent links
  -- and bank posting against the actual bank record, never a balance delta.
  select * into charge from public.plaid_transactions p
  where p.household_id = p_household_id
    and p.plaid_transaction_id = p_pending_plaid_transaction_id
    and p.plaid_account_id::text = p_pending_account_id
    and p.pending and p.removed_at is null
  for update;
  if not found then
    raise exception 'This charge is no longer pending. Refresh Activity';
  end if;

  if p_bucket_id is not null then
    if charge.amount >= -0.005 or lower(charge.amount::text) in ('nan','infinity','-infinity')
      or round(-charge.amount, 2) is distinct from p_pending_amount
      or charge.transaction_date is distinct from p_pending_date
      or lower(regexp_replace(btrim(coalesce(nullif(charge.merchant_name,''),charge.name)), '[[:space:]]+', ' ', 'g')) = 'pending bank hold'
    then
      raise exception 'Choose a current pending expense. Refresh Activity and check the amount';
    end if;
    if not exists (
      select 1 from public.plaid_accounts a
      where a.household_id = p_household_id and a.id = charge.plaid_account_id and a.is_active
    ) then
      raise exception 'Choose a current transaction from an active household account';
    end if;
    perform private.forecast_account_details(p_household_id, p_budget_id, 'bank:' || p_pending_account_id);

    select * into bucket from public.goals g
    where g.id = p_bucket_id and g.household_id = p_household_id
      and g.budget_id is not distinct from p_budget_id
      and g.goal_type = 'planned_expense' and g.closed_at is null and g.archived_at is null
    for update;
    if not found then raise exception 'Choose an open spending bucket in this budget'; end if;
  end if;

  select * into link from public.pending_plan_matches m
  where m.household_id = p_household_id and m.pending_plaid_transaction_id = p_pending_plaid_transaction_id
  for update;
  if found and (
    link.budget_id is distinct from p_budget_id or link.pending_account_id is distinct from p_pending_account_id
    or link.status in ('ready_review','completed') or link.posted_transaction_id is not null
    or link.posted_plaid_transaction_id is not null or link.posted_amount is not null
    or (link.status = 'active' and link.target_type <> 'bucket')
  ) then
    raise exception 'This charge has another match or has posted. Refresh Activity';
  end if;

  if p_bucket_id is null then
    if link.id is null or link.target_type <> 'bucket' or link.target_id is distinct from p_expected_bucket_id
      or link.status not in ('active','cancelled') then
      raise exception 'The bucket assignment changed. Refresh Activity';
    end if;
    if link.status = 'active' then
      update public.pending_plan_matches set status = 'cancelled', updated_at = clock_timestamp()
      where id = link.id returning * into link;
    end if;
    return to_jsonb(link);
  end if;

  if link.status = 'active' and link.target_id = p_bucket_id then
    return to_jsonb(link); -- identical retry
  end if;
  if (case when link.status = 'active' then link.target_id end) is distinct from p_expected_bucket_id then
    raise exception 'The bucket assignment changed. Refresh Activity';
  end if;

  held := private.pending_bucket_total(p_household_id, p_budget_id, p_bucket_id);
  available := round(bucket.target_amount - bucket.current_amount - held, 2);
  if available is null or available <= 0 or lower(available::text) in ('nan','infinity','-infinity') then
    raise exception 'Choose a spending bucket with money left';
  end if;

  if held > 0 and p_pending_amount > available then
    raise exception 'Other pending charges already use this money. Choose another bucket or raise its budget';
  end if;

  -- A lone larger debit can be split when it posts. Retain the entire bank
  -- amount and the available bucket limit separately for review.
  if link.id is null then
    insert into public.pending_plan_matches (
      user_id, household_id, budget_id, pending_plaid_transaction_id, pending_account_id,
      target_type, target_id, target_name, occurrence_date, planned_amount,
      pending_amount, pending_transaction_date, created_by
    ) values (
      actor, p_household_id, p_budget_id, charge.plaid_transaction_id, charge.plaid_account_id::text,
      'bucket', bucket.id, bucket.name, charge.transaction_date, available,
      round(-charge.amount, 2), charge.transaction_date, actor
    ) returning * into link;
  else
    -- Preserve the source identity and original creator on household edits.
    update public.pending_plan_matches set
      target_type = 'bucket', target_id = bucket.id, target_name = bucket.name,
      occurrence_date = charge.transaction_date, planned_amount = available,
      status = 'active', updated_at = clock_timestamp()
    where id = link.id returning * into link;
  end if;
  return to_jsonb(link);
end
$$;

create or replace function public.assign_pending_bucket(
  p_pending_plaid_transaction_id text,
  p_bucket_id text,
  p_household_id uuid,
  p_budget_id uuid,
  p_pending_amount numeric,
  p_pending_account_id text,
  p_pending_date date,
  p_expected_bucket_id text default null
) returns jsonb
language sql security invoker set search_path = ''
as $$
  select private.assign_pending_bucket(
    p_pending_plaid_transaction_id, p_bucket_id, p_household_id, p_budget_id,
    p_pending_amount, p_pending_account_id, p_pending_date, p_expected_bucket_id
  )
$$;
revoke all on function private.assign_pending_bucket(text,text,uuid,uuid,numeric,text,date,text),
  public.assign_pending_bucket(text,text,uuid,uuid,numeric,text,date,text)
  from public, anon, authenticated, service_role;
grant execute on function private.assign_pending_bucket(text,text,uuid,uuid,numeric,text,date,text),
  public.assign_pending_bucket(text,text,uuid,uuid,numeric,text,date,text)
  to authenticated;

-- The posted review operation can update the goal before changing the bank
-- transaction to matched. Validate the final balance at commit so the same
-- charge never counts as both a reservation and a posted purchase.
create or replace function private.guard_pending_bucket_changes()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  bucket public.goals%rowtype;
  held numeric;
begin
  if old.goal_type is distinct from 'planned_expense' or not exists (
    select 1 from public.pending_plan_matches m
    where m.target_type = 'bucket' and m.target_id = old.id
      and m.household_id = old.household_id and m.budget_id is not distinct from old.budget_id
      and m.status in ('active','ready_review','expired')
  ) then return null; end if;
  select * into bucket from public.goals g
  where g.id = old.id and g.household_id = old.household_id
    and g.budget_id is not distinct from old.budget_id
    and g.goal_type = 'planned_expense' and g.closed_at is null and g.archived_at is null;
  held := private.pending_bucket_total(old.household_id, old.budget_id, old.id);
  if bucket.id is null then
    if held > 0 then
      raise exception 'Remove or review the pending charges before closing or deleting this bucket';
    end if;
    -- A delayed bank replacement must not revive an expired assignment
    -- after its destination has disappeared.
    update public.pending_plan_matches
    set status = 'cancelled', updated_at = clock_timestamp()
    where household_id = old.household_id and budget_id is not distinct from old.budget_id
      and target_type = 'bucket' and target_id = old.id
      and status in ('active','ready_review','expired');
  elsif held > 0 and (bucket.current_amount > old.current_amount or bucket.target_amount < old.target_amount)
      and bucket.target_amount - bucket.current_amount < held - 0.005 then
    raise exception 'This bucket has pending charges. Keep enough money for them or change their assignments';
  end if;
  return null;
end
$$;
revoke all on function private.guard_pending_bucket_changes() from public, anon, authenticated, service_role;

create constraint trigger goals_guard_pending_bucket_changes
after update or delete on public.goals deferrable initially deferred
for each row execute function private.guard_pending_bucket_changes();

comment on column public.pending_plan_matches.target_type is
  'Temporary payment link to a bill, manual Activity entry or spending bucket. Only posted review records a bucket purchase.';
notify pgrst, 'reload schema';
