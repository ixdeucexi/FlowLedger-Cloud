-- Confirm the posted amount as the final payment for one bill occurrence.
-- Keep the original allocation estimate and undo snapshot. No new cash event.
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
  month_start date := date_trunc('month',p_occurrence_date)::date;
begin
  if auth.uid() is null then raise exception 'Sign in to confirm a payment'; end if;
  select * into posted from public.transactions
   where id=p_transaction_id and household_id is not null and private.is_household_editor(household_id)
     and source='plaid' and amount<0 and not pending and removed_at is null and deleted_at is null
     and transfer_group_id is null and debt_applied_bill_id is null and coalesce(debt_applied_amount,0)=0
     and review_status='matched' and review_resolution='bill' and linked_bill_id=p_bill_id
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
   where id=p_bill_id and not is_debt and household_id=posted.household_id
     and budget_id is not distinct from posted.budget_id for update;
  if not found then raise exception 'This bill changed. Refresh Activity'; end if;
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
    or bill.amount is distinct from p_expected_planned then
    raise exception 'This bill amount changed. Refresh Activity';
  end if;

  -- Undo clears a temporary estimate and cannot restore a prior custom edit.
  -- Automatic settlements have their own savings and undo workflow.
  if adjustment.custom_amount is not null or posted.auto_matched is not false then
    raise exception 'This bill amount changed or has an automatic match. Check Activity';
  end if;

  -- A single bank match does not prove the month has just one installment.
  -- A moved date or separate price could be overwritten by a month estimate.
  if one_installment and bill.frequency in ('monthly','quarterly','yearly')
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
  update public.transactions set review_allocations=saved where id=posted.id returning * into strict posted;
  -- Only a single due date can safely take a monthly estimate. Undo clears
  -- this temporary estimate. Never replace a pre-existing month edit.
  update public.monthly_overrides set paid_amount=paid_total,actual_amount=paid_total,
    custom_amount=case when one_installment and bill.frequency in ('monthly','quarterly','yearly')
      then paid_total else custom_amount end
    where id=adjustment.id returning * into strict adjustment;
  return jsonb_build_object('transaction',posted,'override',adjustment);
end;
$$;

create or replace function public.close_matched_bill_payment(
  p_transaction_id text, p_bill_id text, p_occurrence_date date,
  p_expected_amount numeric, p_expected_planned numeric
) returns jsonb language sql volatile security invoker set search_path = '' as $$
  select private.close_matched_bill_payment(p_transaction_id,p_bill_id,p_occurrence_date,
    p_expected_amount,p_expected_planned)
$$;
revoke all on function private.close_matched_bill_payment(text,text,date,numeric,numeric) from public,anon,service_role;
revoke all on function public.close_matched_bill_payment(text,text,date,numeric,numeric) from public,anon,service_role;
grant execute on function private.close_matched_bill_payment(text,text,date,numeric,numeric) to authenticated;
grant execute on function public.close_matched_bill_payment(text,text,date,numeric,numeric) to authenticated;
