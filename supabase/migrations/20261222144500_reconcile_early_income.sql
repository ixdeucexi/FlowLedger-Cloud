-- Explicit confirmation only. Keep the cash date and recurring schedule intact.
-- The standard review and undo paths already support a future occurrence and
-- restoring suppressed rows. Only a pristine manual income can use that snapshot.
create or replace function private.reconcile_early_income(
  p_transaction_id text, p_income_id text, p_occurrence_date date, p_planned_amount numeric,
  p_bank_date date, p_income_name text, p_skipped boolean, p_manual_id text, p_manual_date date
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  bank public.transactions%rowtype;
  income public.incomes%rowtype;
  manual public.transactions%rowtype;
  prior public.transaction_reconciliations%rowtype;
  anchor_date date;
  expected numeric;
  account_ref text;
  selected jsonb;
  result jsonb;
  saved_allocations jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to review deposits'; end if;
  select * into bank from public.transactions
   where id=p_transaction_id and source='plaid' and amount>0 and pending is not true
     and removed_at is null and deleted_at is null and transfer_group_id is null
     and household_id is not null and private.is_household_editor(household_id)
   for update;
  if not found or not private.has_review_center_entitlement(bank.household_id)
    or not private.forecast_posted_cash_account(bank.household_id,bank.plaid_account_id) then
    raise exception 'This posted deposit is unavailable for review';
  end if;
  if p_bank_date is null or bank.date::date is distinct from p_bank_date
    or p_planned_amount is distinct from bank.amount or bank.amount >= 'Infinity'::numeric
    or p_occurrence_date is null or date_trunc('month',p_occurrence_date)
      <> date_trunc('month',p_bank_date) + interval '1 month'
    or (p_manual_id is null) <> (p_manual_date is null) or p_skipped is null then
    raise exception 'Deposit details changed. Refresh Review and try again';
  end if;
  selected := jsonb_build_object('manualId',p_manual_id,'manualDate',p_manual_date,
    'skipped',p_skipped,'incomeName',p_income_name);
  select * into prior from public.transaction_reconciliations where transaction_id=bank.id for update;
  if found or bank.review_status is distinct from 'needs_review' then
    if bank.review_status='matched' and prior.resolution='income' and prior.target_id=p_income_id
      and prior.occurrence_date=p_occurrence_date and prior.planned_amount=p_planned_amount
      and prior.restore_snapshot->'earlyIncomeChoice'=selected then
      return jsonb_build_object('transaction_id',bank.id,'resolution','income','allocations',prior.allocations,'retry',true);
    end if;
    raise exception 'This deposit has a different review. Refresh Activity';
  end if;

  select * into income from public.incomes where id=p_income_id and household_id=bank.household_id
    and budget_id is not distinct from bank.budget_id for update;
  if not found or income.name is distinct from p_income_name
    or p_occurrence_date < nullif(income.start_date,'')::date
    or (coalesce(income.excluded_dates,'[]'::jsonb) ? p_occurrence_date::text) is distinct from p_skipped then
    raise exception 'This payday changed. Refresh Review';
  end if;
  anchor_date := coalesce(nullif(income.next_payment_date,''),nullif(income.start_date,''))::date;
  if anchor_date is null or not (case income.frequency
    when 'monthly' then extract(day from p_occurrence_date)=least(extract(day from anchor_date),
      extract(day from (date_trunc('month',p_occurrence_date) + interval '1 month - 1 day')))
    when 'weekly' then (p_occurrence_date-anchor_date)%7=0
    when 'biweekly' then (p_occurrence_date-anchor_date)%14=0
    else false end) then
    raise exception 'Choose a scheduled payday next month';
  end if;
  select (item->>'amount')::numeric into expected
    from jsonb_array_elements(income.amount_history) with ordinality history(item,pos)
   where left(item->>'effective_from',7)<=to_char(p_occurrence_date,'YYYY-MM')
   order by item->>'effective_from' desc,pos desc limit 1;
  if coalesce(expected,income.amount) is distinct from bank.amount or exists (
    select 1 from public.transaction_reconciliations r where r.household_id=bank.household_id
      and r.budget_id is not distinct from bank.budget_id and r.resolution='income'
      and r.target_id=income.id and r.occurrence_date=p_occurrence_date
  ) then raise exception 'This payday changed or has already been received. Refresh Review'; end if;

  if p_manual_id is not null then
    select * into manual from public.transactions
     where id=p_manual_id and household_id=bank.household_id and budget_id is not distinct from bank.budget_id
       and (source is null or source='manual') and category='Income'
       and lower(btrim(note))=lower(btrim(income.name)) and nullif(btrim(note),'') is not null
       and amount=bank.amount and date::date=p_manual_date and p_manual_date>=p_bank_date
       and date_trunc('month',p_manual_date)=date_trunc('month',p_bank_date)
       and (forecast_account_ref is not null or account_id is not null)
       and pending is not true and removed_at is null and deleted_at is null
       and import_hash is null and transfer_group_id is null and plaid_account_id is null and plaid_transaction_id is null
       and linked_plan_id is null and linked_plan_type is null and linked_bill_id is null and linked_income_id is null
       and debt_applied_bill_id is null and coalesce(debt_applied_amount,0)=0
       and review_status='legacy_reviewed' and review_resolution is null and reviewed_by is null and reviewed_at is null
       and coalesce(review_allocations,'[]'::jsonb)='[]'::jsonb
       and not exists(select 1 from public.transaction_reconciliations r where r.transaction_id=p_manual_id)
     for update;
    if not found then raise exception 'The manual income changed. Check Activity before replacing it'; end if;
    select private.forecast_account_details(bank.household_id,bank.budget_id,'bank:'||a.id::text,false)->>'ref'
      into account_ref from public.plaid_accounts a where a.household_id=bank.household_id
      and a.user_id=bank.user_id and a.plaid_account_id=bank.plaid_account_id;
    if account_ref is null or (manual.forecast_account_ref is not null and account_ref is distinct from
      (private.forecast_account_details(bank.household_id,bank.budget_id,manual.forecast_account_ref,false)->>'ref'))
      or (manual.account_id is not null and account_ref is distinct from
      (private.forecast_account_details(bank.household_id,bank.budget_id,'manual:'||manual.account_id,false)->>'ref')) then
      raise exception 'Choose a manual deposit in the same bank account';
    end if;
  end if;

  result := private.reconcile_transaction(bank.id,'income',income.id,p_occurrence_date,bank.amount,'exact',null);
  -- Pin this explicitly confirmed occurrence even when the original payday was
  -- excluded. Never infer this match from a shared dollar amount.
  saved_allocations := jsonb_set(result->'allocations','{0,earlyIncome}','true'::jsonb);
  if p_manual_id is not null then
    update public.transactions set removed_at=now() where id=manual.id;
  end if;
  update public.transactions set review_allocations=saved_allocations where id=bank.id;
  update public.transaction_reconciliations r set allocations=saved_allocations,
    restore_snapshot=r.restore_snapshot || jsonb_build_object('earlyIncomeChoice',selected)
      || case when p_manual_id is null then '{}'::jsonb else
           jsonb_build_object('suppressedMirrorIds',coalesce(r.restore_snapshot->'suppressedMirrorIds','[]'::jsonb)
             || jsonb_build_array(manual.id)) end
    where r.transaction_id=bank.id and r.resolution='income';
  if not found then raise exception 'Could not save the income review'; end if;
  return result || jsonb_build_object('allocations',saved_allocations);
end;
$$;

create or replace function public.reconcile_early_income(
  p_transaction_id text, p_income_id text, p_occurrence_date date, p_planned_amount numeric,
  p_bank_date date, p_income_name text, p_skipped boolean, p_manual_id text, p_manual_date date
) returns jsonb language sql volatile security invoker set search_path = '' as $$
  select private.reconcile_early_income(p_transaction_id,p_income_id,p_occurrence_date,p_planned_amount,
    p_bank_date,p_income_name,p_skipped,p_manual_id,p_manual_date)
$$;
revoke all on function private.reconcile_early_income(text,text,date,numeric,date,text,boolean,text,date) from public,anon,service_role;
revoke all on function public.reconcile_early_income(text,text,date,numeric,date,text,boolean,text,date) from public,anon,service_role;
grant execute on function private.reconcile_early_income(text,text,date,numeric,date,text,boolean,text,date) to authenticated;
grant execute on function public.reconcile_early_income(text,text,date,numeric,date,text,boolean,text,date) to authenticated;
