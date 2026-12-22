-- One record per automatically settled bill below its estimate. A decision
-- is part of this ledger, not a second cash transaction. Clients can read
-- the household's notices only through the scoped getter below.
create table private.auto_bill_savings (
  transaction_id text primary key references public.transactions(id) on delete cascade,
  household_id uuid not null,
  budget_id uuid not null,
  actor_id uuid not null,
  bill_id text not null,
  bill_name text not null,
  amount numeric not null check (amount > 0 and amount < 'Infinity'::numeric and amount = round(amount, 2)),
  status text not null default 'pending' check (status in ('pending', 'routed', 'available', 'released')),
  payment_id text,
  payment_date date,
  debt_id text,
  debt_name text,
  routed_amount numeric not null default 0 check (
    routed_amount >= 0 and routed_amount <= amount and routed_amount = round(routed_amount, 2)
  ),
  prior_custom_amount numeric,
  matched_override jsonb,
  created_at timestamptz not null default now()
);
create index auto_bill_savings_plan on private.auto_bill_savings (household_id, budget_id, created_at desc);
alter table private.auto_bill_savings enable row level security;
revoke all on private.auto_bill_savings from public, anon, authenticated, service_role;

-- Use the same member check as the household plan. Undo, bank corrections
-- and deleted or removed charges must not leave a current savings notice.
create function private.get_auto_bill_savings(p_household_id uuid, p_budget_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'transaction_id', s.transaction_id, 'household_id', s.household_id, 'budget_id', s.budget_id,
    'is_actor', s.actor_id = auth.uid(), 'bill_id', s.bill_id, 'bill_name', s.bill_name,
    'amount', s.amount, 'status', s.status, 'payment_id', s.payment_id,
    'payment_date', s.payment_date, 'debt_id', s.debt_id, 'debt_name', s.debt_name,
    'routed_amount', s.routed_amount, 'created_at', s.created_at
  ) order by s.created_at desc, s.transaction_id), '[]'::jsonb)
  from private.auto_bill_savings s
  join public.transactions t on t.id = s.transaction_id
    and t.household_id = s.household_id and t.budget_id = s.budget_id
    and t.auto_matched and not t.pending and t.deleted_at is null and t.removed_at is null
    and t.review_status = 'matched' and t.review_resolution = 'bill'
    and t.reviewed_by = s.actor_id and t.linked_bill_id = s.bill_id
  join public.transaction_reconciliations r on r.transaction_id = t.id
    and r.household_id = s.household_id and r.budget_id = s.budget_id
    and r.resolution = 'bill' and r.settlement = 'full' and r.target_id = s.bill_id
    and r.reviewed_by = s.actor_id and t.amount < 0 and r.planned_amount + t.amount = s.amount
  where auth.uid() is not null and private.is_household_member(p_household_id)
    and s.household_id = p_household_id and s.budget_id = p_budget_id
$$;
create function public.get_auto_bill_savings(p_household_id uuid, p_budget_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select private.get_auto_bill_savings(p_household_id, p_budget_id)
$$;
revoke all on function private.get_auto_bill_savings(uuid,uuid), public.get_auto_bill_savings(uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.get_auto_bill_savings(uuid,uuid), public.get_auto_bill_savings(uuid,uuid)
  to authenticated;

-- The existing bill unmatch function restores the paid fields after
-- deleting the match, but not the estimate changed by a full settlement.
-- Restore that one value only for the exact original override version.
-- Releasing a rollover never deletes a bill match and cannot fire this.
create function private.restore_auto_bill_estimate()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or private.is_household_editor(old.household_id) is not true then
    return null;
  end if;
  update public.monthly_overrides o set custom_amount = s.prior_custom_amount
  from private.auto_bill_savings s
  join public.transactions t on t.id = s.transaction_id and t.household_id = s.household_id
    and t.budget_id = s.budget_id and t.auto_matched and t.linked_bill_id = s.bill_id
  where s.transaction_id = old.transaction_id and s.bill_id = old.bill_id
    and s.household_id = old.household_id and s.budget_id = old.budget_id
    and s.amount = old.planned_amount - old.matched_amount
    and o.id = old.override_id and o.household_id = s.household_id
    and o.budget_id = s.budget_id and o.bill_id = s.bill_id and o.custom_amount = old.matched_amount
    and o.custom_amount is distinct from s.prior_custom_amount
    and s.matched_override = jsonb_build_object('row',to_jsonb(o),'version',o.xmin::text);
  return null;
end
$$;
revoke all on function private.restore_auto_bill_estimate() from public, anon, authenticated, service_role;
create trigger restore_auto_bill_estimate after delete on public.bill_transaction_matches
for each row when (old.settlement='full' and old.matched_amount < old.planned_amount)
execute function private.restore_auto_bill_estimate();

create or replace function public.restore_bill_custom_amount_after_review_undo()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_transaction_date date;
  v_month integer;
  v_year integer;
  v_remaining_total numeric := 0;
  v_has_remaining_lower_full boolean := false;
begin
  if old.resolution <> 'bill' or old.target_id is null then
    return old;
  end if;

  -- An automatic full settlement below the estimate already restored its
  -- prior value on unmatch (or preserved a later edit). Do not clear it.
  if old.settlement = 'full' and exists (
    select 1 from public.transactions t where t.id = old.transaction_id
      and t.household_id = old.household_id and t.budget_id = old.budget_id
      and t.auto_matched and t.review_status = 'matched' and t.review_resolution = 'bill'
      and t.amount < 0 and old.planned_amount > -t.amount
  ) then return old; end if;

  select transaction.date::date
  into v_transaction_date
  from public.transactions transaction
  where transaction.id = old.transaction_id;

  if v_transaction_date is null then
    return old;
  end if;
  v_month := extract(month from v_transaction_date)::integer - 1;
  v_year := extract(year from v_transaction_date)::integer;

  select
    coalesce(sum(match.matched_amount), 0),
    coalesce(bool_or(
      reconciliation.settlement = 'full'
      and reconciliation.planned_amount > match.matched_amount + 0.005
    ), false)
  into v_remaining_total, v_has_remaining_lower_full
  from public.bill_transaction_matches match
  left join public.transaction_reconciliations reconciliation
    on reconciliation.transaction_id = match.transaction_id
  where match.bill_id = old.target_id
    and match.match_month = v_month
    and match.match_year = v_year;

  update public.monthly_overrides override
  set custom_amount = case
    when v_has_remaining_lower_full then v_remaining_total
    else null
  end
  where override.bill_id = old.target_id
    and override.month = v_month
    and override.year = v_year;

  return old;
end;
$$;

-- Keep all existing bank lineage, account, permission and single-use checks.
create or replace function private.try_pending_auto_match(
  m public.pending_plan_matches, t public.transactions, p_planned_amount numeric
) returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  payer jsonb;
  target_ref text;
  manual public.transactions;
  bucket public.goals;
  bill public.bills;
  adjustment public.monthly_overrides;
  movement public.bill_date_moves;
  scheduled numeric;
  held numeric;
  gross numeric;
  month_start date := date_trunc('month',m.occurrence_date)::date;
  original_date date := m.occurrence_date;
  anchor_date date;
begin
  if t.id is null or t.source is distinct from 'plaid' or t.pending is not false
    or t.deleted_at is not null or t.removed_at is not null or t.review_status is distinct from 'needs_review'
    or t.linked_bill_id is not null or t.linked_income_id is not null or t.linked_plan_id is not null
    or t.linked_plan_type is not null or t.user_edited_at is not null or t.transfer_group_id is not null
    or t.reviewed_by is not null or t.reviewed_at is not null or t.review_resolution is not null
    or t.matched_occurrence_date is not null or t.auto_matched or t.review_allocations is distinct from '[]'::jsonb
    or coalesce(t.iso_currency_code,'USD') <> 'USD'
    or t.debt_applied_bill_id is not null or coalesce(t.debt_applied_amount,0) <> 0
    or t.plaid_transaction_id is distinct from m.posted_plaid_transaction_id
    or -t.amount is distinct from m.pending_amount or m.posted_amount is distinct from m.pending_amount
    or m.pending_amount <= 0 or m.pending_amount >= 'Infinity'::numeric or m.pending_amount <> round(m.pending_amount,2)
    or p_planned_amount is null or p_planned_amount >= 'Infinity'::numeric
    or (m.target_type <> 'bucket' and p_planned_amount is distinct from m.planned_amount)
    or (m.target_type in ('bill','manual') and (m.planned_amount <= 0 or m.planned_amount <> round(m.planned_amount,2)))
    or exists (select 1 from public.transaction_reconciliations r where r.transaction_id = t.id)
    or exists (select 1 from public.transactions x where x.id <> t.id and x.household_id = t.household_id
      and x.plaid_transaction_id = t.plaid_transaction_id and x.removed_at is null and x.deleted_at is null)
    or exists (
      select 1 from public.pending_plan_matches other
      where other.household_id = m.household_id and other.id <> m.id and other.status in ('active','ready_review')
        and (other.posted_transaction_id = t.id or other.posted_plaid_transaction_id = t.plaid_transaction_id
          or (m.target_type <> 'bucket' and other.target_type = m.target_type and other.target_id = m.target_id
            and (m.target_type = 'manual' or other.occurrence_date = m.occurrence_date)))
    ) then return false;
  end if;

  perform 1 from public.plaid_transactions p join public.plaid_accounts a
    on a.id = p.plaid_account_id and a.user_id = p.user_id and a.household_id = p.household_id
      and a.plaid_account_id = t.plaid_account_id and a.is_active
  where p.household_id = t.household_id and p.user_id = t.user_id
    and p.flowledger_transaction_id = t.id and p.plaid_transaction_id = t.plaid_transaction_id
    and p.plaid_account_id::text = m.pending_account_id and not p.pending and p.removed_at is null
    and p.amount = t.amount and p.transaction_date = t.date::date
    and coalesce(a.currency_code,'USD') = 'USD' and coalesce(p.iso_currency_code,'USD') = 'USD'
    and not exists (
      select 1 from public.plaid_transactions sibling
      where sibling.household_id = p.household_id and sibling.id <> p.id and sibling.removed_at is null
        and (sibling.plaid_transaction_id in (m.pending_plaid_transaction_id,t.plaid_transaction_id)
          or (sibling.plaid_account_id = p.plaid_account_id and sibling.raw->>'pending_transaction_id' = m.pending_plaid_transaction_id))
    )
    and coalesce(nullif(p.raw->>'pending_transaction_id',''),p.plaid_transaction_id) = m.pending_plaid_transaction_id
  for share of p,a;
  if not found or private.forecast_posted_cash_account(t.household_id,t.plaid_account_id) is not true then
    return false;
  end if;
  payer := private.forecast_account_details(t.household_id,t.budget_id,'bank:' || m.pending_account_id,true);
  if payer is null or (t.forecast_account_ref is not null and (payer->'aliases' ? t.forecast_account_ref) is not true)
    or (t.account_id is not null and (payer->'aliases' ? ('manual:' || t.account_id)) is not true) then
    return false;
  end if;

  if m.target_type = 'manual' then
    select * into manual from public.transactions x where x.id = m.target_id and x.id <> t.id
      and x.household_id = t.household_id and x.budget_id is not distinct from t.budget_id for update;
    if not found or (manual.account_id is not null and not (payer->'aliases' ? ('manual:' || manual.account_id))) then
      return false;
    end if;
    target_ref := manual.forecast_account_ref;

  elsif m.target_type = 'bucket' then
    select * into bucket from public.goals g where g.id = m.target_id
      and g.household_id = t.household_id and g.budget_id is not distinct from t.budget_id for update;
    if not found then return false; end if;
    target_ref := bucket.funding_account_ref;
    gross := bucket.target_amount - bucket.current_amount;
    held := private.pending_bucket_total(t.household_id,t.budget_id,bucket.id);
    if gross is null or gross >= 'Infinity'::numeric or gross <> round(gross,2)
      or bucket.current_amount < 0 or held < m.pending_amount or held > gross
      or p_planned_amount <> gross or m.planned_amount < m.pending_amount then return false;
    end if;

  elsif m.target_type = 'bill' then
    -- The existing payment RPC writes the posted month's override. It cannot
    -- safely apply a different month's installment automatically.
    if date_trunc('month',t.date::date)::date <> month_start then return false; end if;
    select * into bill from public.bills b where b.id = m.target_id and b.household_id = t.household_id
      and b.budget_id is not distinct from t.budget_id for update;
    if not found then return false; end if;
    target_ref := bill.funding_account_ref;
    select * into adjustment from public.monthly_overrides o where o.bill_id = bill.id and o.household_id = t.household_id
      and o.year = extract(year from m.occurrence_date) and o.month = extract(month from m.occurrence_date)-1 for update;
    if found and (adjustment.budget_id is distinct from t.budget_id
      or ((bill.frequency not in ('weekly','biweekly') or adjustment.paid_date is null)
        and (adjustment.paid_amount <> 0 or adjustment.actual_amount is not null or adjustment.paid_date is not null))
      or adjustment.paid_date = m.occurrence_date) then return false;
    end if;
    for movement in select * from public.bill_date_moves d where d.bill_id = bill.id and d.household_id = t.household_id
      and m.occurrence_date in (d.from_date::date,d.to_date::date) for update
    loop
      if movement.budget_id is distinct from t.budget_id or movement.to_date::date is distinct from m.occurrence_date
        or (to_jsonb(movement)->>'is_skipped')::boolean is true or original_date <> m.occurrence_date then return false;
      end if;
      original_date := movement.from_date::date;
      scheduled := movement.custom_amount;
    end loop;
    scheduled := coalesce(scheduled,case when bill.is_debt then adjustment.planned_debt_amount end,
      case when not bill.is_debt or adjustment.custom_amount > 0.005 then adjustment.custom_amount end,bill.amount);
    anchor_date := coalesce(nullif(bill.next_payment_date,''),nullif(bill.start_date,''))::date;
    if scheduled is distinct from m.planned_amount
      or (bill.is_debt and (bill.balance < m.pending_amount or exists (
        select 1 from jsonb_array_elements(bill.debt_payment_pauses) pause
        where m.occurrence_date >= (pause->>'start_date')::date and m.occurrence_date < (pause->>'resume_date')::date)))
      or (nullif(bill.start_date,'')::date > original_date or nullif(bill.end_date,'')::date < original_date)
      or (bill.frequency not in ('weekly','biweekly') and extract(day from original_date) <>
        least(coalesce(adjustment.custom_due_day,bill.due_day),extract(day from date_trunc('month',original_date) + interval '1 month - 1 day')))
      or (bill.frequency = 'weekly' and coalesce(bill.day_of_week,extract(dow from anchor_date),0) <> extract(dow from original_date))
      or (bill.frequency = 'biweekly' and (anchor_date is null or (original_date - anchor_date) % 14 <> 0))
      or (bill.frequency = 'yearly' and (anchor_date is null or original_date < anchor_date
        or extract(month from original_date) <> extract(month from anchor_date)))
      or (bill.frequency = 'quarterly' and (anchor_date is null or date_trunc('month',original_date) < date_trunc('month',anchor_date)
        or (extract(month from original_date) - extract(month from anchor_date)) % 3 <> 0))
      or exists (select 1 from public.bill_transaction_matches x where x.bill_id = bill.id
        and x.household_id = t.household_id and (x.occurrence_date = m.occurrence_date
          or (x.occurrence_date is null and x.match_month = extract(month from m.occurrence_date)-1 and x.match_year = extract(year from m.occurrence_date))))
      or exists (select 1 from public.transactions x where x.linked_bill_id = bill.id and x.household_id = t.household_id
        and x.deleted_at is null and x.removed_at is null and not x.pending and x.amount < 0
        and coalesce(x.matched_occurrence_date,x.date::date) = m.occurrence_date)
    then return false; end if;
  else
    return false;
  end if;

  if target_ref is not null and (payer->'aliases' ? target_ref) is not true then return false; end if;
  update private.pending_auto_intents i set approving = true
    where i.match_id = m.id and i.actor_id = auth.uid() and not i.approving
      and i.target_state = private.pending_auto_target_state(m);
  if not found then return false; end if;

  if m.target_type = 'manual' then
    perform private.reconcile_manual_transaction(t.id,manual.id,t.date::date,m.planned_amount,
      case when m.pending_amount = m.planned_amount then 'exact' else 'full' end);
  elsif m.target_type = 'bucket' then
    perform private.reconcile_transaction(t.id,'goal',bucket.id,bucket.target_date::date,gross,
      case when gross = m.pending_amount then 'exact' else 'partial' end,null);
  else
    -- The bank confirmed the exact debit the editor assigned. A lower
    -- ordinary bill settles this occurrence only. A debt shortfall is still
    -- due, and no money is applied to another balance by this match.
    perform private.reconcile_transaction(t.id,'bill',bill.id,m.occurrence_date,scheduled,
      case when m.pending_amount = scheduled then 'exact'
           when m.pending_amount < scheduled and bill.is_debt is not false then 'partial'
           else 'full' end,null);
    if bill.is_debt is false and m.pending_amount < scheduled then
      -- Store only the difference, in the same transaction as settlement.
      -- A separate decision uses the refreshed plan and its safety floor.
      insert into private.auto_bill_savings
        (transaction_id, household_id, budget_id, actor_id, bill_id, bill_name, amount,
          prior_custom_amount, matched_override)
      values (t.id, t.household_id, t.budget_id, auth.uid(), bill.id, bill.name,
        scheduled - m.pending_amount, adjustment.custom_amount,
        case when bill.frequency = 'monthly' then (
          select jsonb_build_object('row',to_jsonb(o),'version',o.xmin::text)
          from public.monthly_overrides o join public.bill_transaction_matches x on x.override_id = o.id
          where x.transaction_id = t.id and o.household_id = t.household_id and o.budget_id = t.budget_id
            and o.bill_id = bill.id and o.custom_amount = m.pending_amount
        ) end);
    end if;
  end if;
  if not exists (select 1 from public.transactions x join public.pending_plan_matches l on l.posted_transaction_id = x.id
    where x.id = t.id and x.review_status = 'matched' and x.auto_matched and x.reviewed_by = auth.uid()
      and l.id = m.id and l.status = 'completed' and not l.auto_approval_ready) then
    raise exception 'Automatic approval did not complete';
  end if;
  return true;
end
$$;

notify pgrst, 'reload schema';
