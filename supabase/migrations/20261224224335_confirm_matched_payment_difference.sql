-- Confirm a smaller payment before releasing the difference. Reuse the
-- 20261221210258 pending matcher: the assigned bank debit still posts
-- automatically, but an estimate is never treated as proof of settlement.
-- No existing payment, automatic savings decision or plan is migrated.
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
    -- Use the same settlement as the explicit bill-match action. The
    -- estimate is preserved, and only the actual bank debit is applied.
    perform private.reconcile_transaction(t.id,'bill',bill.id,m.occurrence_date,scheduled,
      case when m.pending_amount < scheduled then 'partial'
           when m.pending_amount > scheduled then 'full'
           else 'exact' end,null);
  end if;
  if not exists (select 1 from public.transactions x join public.pending_plan_matches l on l.posted_transaction_id = x.id
    where x.id = t.id and x.review_status = 'matched' and x.auto_matched and x.reviewed_by = auth.uid()
      and l.id = m.id and l.status = 'completed' and not l.auto_approval_ready) then
    raise exception 'Automatic approval did not complete';
  end if;
  return true;
end
$$;

-- Reclassify only the matched occurrence, preserving actual money and
-- the original Undo snapshot. No new cash or principal adjustment.
create or replace function private.close_matched_bill_payment(
  p_transaction_id text, p_bill_id text, p_occurrence_date date,
  p_expected_amount numeric, p_expected_planned numeric
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  posted public.transactions%rowtype;
  review public.transaction_reconciliations%rowtype;
  bill public.bills%rowtype;
  matched public.bill_transaction_matches%rowtype;
  adjustment public.monthly_overrides%rowtype;
  saved jsonb;
  paid_total numeric;
  latest_payment date;
  one_installment boolean;
  date_price numeric;
  month_start date := date_trunc('month',p_occurrence_date)::date;
begin
  if auth.uid() is null then raise exception 'Sign in to confirm a payment'; end if;
  select * into posted from public.transactions
   where id=p_transaction_id and household_id is not null and private.is_household_editor(household_id)
     and source='plaid' and amount<0 and not pending and removed_at is null and deleted_at is null
     and transfer_group_id is null and linked_income_id is null and linked_plan_id is null
     and review_status='matched' and review_resolution='bill'
     and (linked_bill_id=p_bill_id or (linked_bill_id is null and match_reason='confirmed_bill_match'))
     and matched_occurrence_date=p_occurrence_date
   for update;
  if not found or private.has_review_center_entitlement(posted.household_id) is not true then
    raise exception 'This matched payment is unavailable. Refresh Activity';
  end if;
  if -posted.amount is distinct from p_expected_amount or p_expected_planned is null
    or p_expected_planned <= p_expected_amount or p_expected_planned >= 'Infinity'::numeric then
    raise exception 'This amount changed. Refresh Activity';
  end if;

  select * into review from public.transaction_reconciliations
   where transaction_id=posted.id and household_id=posted.household_id
     and budget_id is not distinct from posted.budget_id and resolution='bill' and target_id=p_bill_id
     and occurrence_date=p_occurrence_date and planned_amount=p_expected_planned
     and settlement in ('partial','full') and allocations=posted.review_allocations
   for update;
  if not found or jsonb_array_length(review.allocations)<>1
    or not (review.allocations->0 @> jsonb_build_object(
      'type','bill','targetId',p_bill_id,'occurrenceDate',p_occurrence_date,
      'amount',p_expected_amount,'plannedAmount',p_expected_planned,'settlement',review.settlement)) then
    raise exception 'This review changed. Check the match in Activity';
  end if;

  select * into bill from public.bills
   where id=p_bill_id and household_id=posted.household_id
     and budget_id is not distinct from posted.budget_id for update;
  -- Debt sync may already have applied the posted debit. Never apply it
  -- here, reverse it, or accept principal from a different payment.
  if not found or (bill.is_debt and posted.linked_bill_id is distinct from bill.id)
     or not ((posted.debt_applied_bill_id is null and posted.debt_applied_amount=0)
       or (bill.is_debt and posted.debt_applied_bill_id is not distinct from bill.id
           and posted.debt_applied_amount=p_expected_amount)) then
    raise exception 'This bill changed. Refresh Activity';
  end if;
  -- A genuine automatic posting retains its completed intent. Leave older
  -- rollovers and their separate release/undo records untouched.
  if posted.auto_matched is null or (posted.auto_matched and (
    not exists (
      select 1 from public.pending_plan_matches m
       where m.household_id=posted.household_id and m.budget_id=posted.budget_id
         and m.posted_transaction_id=posted.id and m.posted_plaid_transaction_id=posted.plaid_transaction_id
         and m.status='completed' and m.target_type='bill' and m.target_id=bill.id
         and m.occurrence_date=p_occurrence_date and m.planned_amount=p_expected_planned
         and m.pending_amount=p_expected_amount and m.posted_amount=p_expected_amount
    ) or exists (select 1 from private.auto_bill_savings where transaction_id=posted.id)
  )) then
    raise exception 'This automatic match has changed or was already handled. Check Activity';
  end if;
  select * into matched from public.bill_transaction_matches
   where transaction_id=posted.id and household_id=posted.household_id
     and budget_id is not distinct from posted.budget_id and bill_id=bill.id
     and occurrence_date=p_occurrence_date and transaction_date=posted.date::date
     and matched_amount=p_expected_amount and planned_amount=p_expected_planned
     and settlement=review.settlement and match_month=extract(month from p_occurrence_date)-1
     and match_year=extract(year from p_occurrence_date) for update;
  if not found then raise exception 'This payment changed. Refresh Activity'; end if;
  select * into adjustment from public.monthly_overrides
   where id=matched.override_id and household_id=posted.household_id
     and budget_id is not distinct from posted.budget_id and bill_id=bill.id
     and month=matched.match_month and year=matched.match_year for update;
  if not found then raise exception 'This payment month changed. Refresh Activity'; end if;

  -- A retry may return the committed result, never reapply an old edit.
  if review.settlement='full' then
    return jsonb_build_object('transaction',posted,'override',adjustment);
  end if;
  if matched.baseline_paid_amount<>0 or coalesce(matched.baseline_actual_amount,0)<>0 then
    raise exception 'This bill also has a manual payment. Check Activity';
  end if;
  if exists (select 1 from public.pending_plan_matches
      where household_id=posted.household_id and budget_id is not distinct from posted.budget_id
        and target_type='bill' and target_id=bill.id and occurrence_date=p_occurrence_date
        and status in ('active','ready_review'))
    or exists (select 1 from public.bill_transaction_matches m
      where m.bill_id=bill.id and m.transaction_id<>posted.id
        and (m.occurrence_date=p_occurrence_date or (m.occurrence_date is null and m.override_id=adjustment.id))) then
    raise exception 'Another payment needs review for this date. Check Activity';
  end if;

  -- Weekly installments share an override. Preserve cash already matched to
  -- other dates, and never replace a recurring per-occurrence amount with it.
  select sum(matched_amount),max(transaction_date),count(*)=1
    into paid_total,latest_payment,one_installment
    from public.bill_transaction_matches
   where override_id=adjustment.id and bill_id=bill.id and household_id=posted.household_id
     and budget_id is not distinct from posted.budget_id;
  if adjustment.actual_amount is distinct from paid_total
    or adjustment.paid_date is distinct from latest_payment
    or adjustment.paid_amount not in (paid_total,p_expected_planned)
    -- Manual Undo clears custom_amount. Never replace a personal estimate.
    or (not posted.auto_matched and adjustment.custom_amount is not null) then
    raise exception 'This bill amount changed. Refresh Activity';
  end if;

  -- Optional debt extras belong to the payoff planner. They must never
  -- appear as a newly available difference on a required payment.
  if bill.is_debt and p_expected_planned > least(bill.amount,adjustment.required_debt_amount) then
    raise exception 'This debt includes an optional extra. Check the payoff planner';
  end if;
  -- Use the effective price of the moved occurrence, if any.
  begin
    select d.custom_amount into strict date_price from public.bill_date_moves d
     where d.bill_id=bill.id and d.household_id=posted.household_id and d.budget_id=posted.budget_id
       and d.to_date=p_occurrence_date and not d.is_skipped for update;
  exception
    when no_data_found then date_price := null;
    when too_many_rows then raise exception 'More than one payment moved to this date. Check Activity';
  end;
  if coalesce(date_price, case when bill.is_debt then adjustment.planned_debt_amount end,
       case when not bill.is_debt or adjustment.custom_amount>0.005 then adjustment.custom_amount end,
       bill.amount) is distinct from p_expected_planned
    or exists (select 1 from public.bill_date_moves d
      where d.bill_id=bill.id and d.household_id=posted.household_id and d.from_date=p_occurrence_date
        and (d.is_skipped or d.to_date<>p_occurrence_date)) then
    raise exception 'This bill amount changed or the payment moved. Refresh Activity';
  end if;

  -- A single bank match does not prove the month has just one installment.
  -- A moved date or separate price could be overwritten by a month estimate.
  if not posted.auto_matched and not bill.is_debt and one_installment and bill.frequency in ('monthly','quarterly','yearly')
    and exists (
      select 1 from public.bill_date_moves d
      where d.bill_id=bill.id and d.household_id=posted.household_id and not d.is_skipped
        and month_start in (date_trunc('month',d.from_date)::date,date_trunc('month',d.to_date)::date)
        and (d.custom_amount is not null or date_trunc('month',d.from_date)<>date_trunc('month',d.to_date))
    ) then
    raise exception 'This month has a moved payment or a separate amount. Check Activity';
  end if;

  saved := jsonb_set(review.allocations,'{0,settlement}','"full"'::jsonb);
  update public.bill_transaction_matches set settlement='full' where transaction_id=posted.id
    returning * into strict matched;
  update public.transaction_reconciliations set settlement='full',allocations=saved,updated_at=now()
    where transaction_id=posted.id returning * into strict review;
  update public.transactions set review_allocations=saved,linked_bill_id=bill.id
    where id=posted.id returning * into strict posted;
  -- Only a single manual ordinary bill takes a temporary monthly estimate.
  -- Debt and auto-matches settle through the dated allocation alone.
  update public.monthly_overrides set paid_amount=paid_total,actual_amount=paid_total,
    custom_amount=case when not posted.auto_matched and not bill.is_debt and one_installment
      and bill.frequency in ('monthly','quarterly','yearly')
      then paid_total else custom_amount end
    where id=adjustment.id returning * into strict adjustment;
  return jsonb_build_object('transaction',posted,'override',adjustment);
end;
$$;

-- Keep the same RPC and role boundaries as the previous implementations.
revoke all on function private.try_pending_auto_match(public.pending_plan_matches,public.transactions,numeric)
  from public,anon,authenticated,service_role;
revoke all on function private.close_matched_bill_payment(text,text,date,numeric,numeric)
  from public,anon,service_role;
grant execute on function private.close_matched_bill_payment(text,text,date,numeric,numeric) to authenticated;

notify pgrst, 'reload schema';
