-- A savings decision is single-use. An automatic contribution is a funding
-- source on a planned extra, never a bank transfer or a principal payment.
create index auto_bill_savings_payment_idx on private.auto_bill_savings(payment_id)
  where status = 'routed';

-- Prevent a stale planner, recent-change undo or unrelated editor from
-- detaching reserved money outside Make available. Other sources remain editable.
create function private.guard_auto_bill_savings_payment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  row_saving private.auto_bill_savings;
  source jsonb;
begin
  if tg_op <> 'INSERT' then
    for row_saving in select * from private.auto_bill_savings
      where status = 'routed' and payment_id = old.id
    loop
      if tg_op = 'DELETE' or (new.household_id, new.budget_id, new.id, new.month, new.year,
        new.payment_date, new.funding_account_ref) is distinct from
        (old.household_id, old.budget_id, old.id, old.month, old.year, old.payment_date, old.funding_account_ref)
        or not exists (
          select 1 from jsonb_array_elements(new.sources) s
          where s->>'reviewTransactionId'=row_saving.transaction_id and s->'autoRollover'='true'::jsonb
        ) or not exists (
          select 1 from jsonb_array_elements(new.allocations) a where a->>'billId' = row_saving.debt_id
            and (a->>'payment')::numeric >= (select sum(routed_amount) from private.auto_bill_savings
              where status='routed' and payment_id=old.id and debt_id=row_saving.debt_id)
        )
      then raise exception 'Make the bill savings available before changing this rollover'; end if;
    end loop;
    if tg_op = 'DELETE' then return old; end if;
  end if;
  for source in select * from jsonb_array_elements(new.sources) s where s->'autoRollover' = 'true'::jsonb
  loop
    if not exists (select 1 from private.auto_bill_savings s where s.status='routed'
      and s.transaction_id=source->>'reviewTransactionId' and s.household_id=new.household_id
      and s.budget_id=new.budget_id and s.payment_id=new.id and s.payment_date=new.payment_date
      and s.bill_id=source->>'billId' and s.debt_id=source->>'debtId'
      and s.routed_amount=(source->>'amount')::numeric and source->>'type'='bill_surplus'
      and source->'pendingBalanceApply'='true'::jsonb)
      or (select count(*) from jsonb_array_elements(new.sources) s
        where s->>'reviewTransactionId'=source->>'reviewTransactionId') <> 1
      or (select sum((s->>'amount')::numeric) from jsonb_array_elements(new.sources) s) is distinct from new.amount
    then raise exception 'Invalid automatic bill savings source'; end if;
  end loop;
  return new;
end
$$;
revoke all on function private.guard_auto_bill_savings_payment() from public, anon, authenticated, service_role;
create trigger guard_auto_bill_savings_payment before insert or update or delete on public.extra_payments
  for each row execute function private.guard_auto_bill_savings_payment();

-- Both the assigning editor and a verified correction use the same
-- compare-and-lock path. A reconciliation or applied source blocks release.
create function private.lock_auto_bill_savings_plan(p_household_id uuid,p_budget_id uuid,debt_date date)
returns public.extra_payments language plpgsql security invoker set search_path=''
as $$
declare
  plan public.extra_payments;
  month_index integer;
  yr integer;
begin
  if debt_date is null then raise exception 'Choose a scheduled payment'; end if;
  yr := extract(year from debt_date);
  month_index := extract(month from debt_date)-1;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    concat_ws(':','bucket-route',p_household_id::text,p_budget_id::text,yr::text,month_index::text),0));
  select * into plan from public.extra_payments e where e.household_id=p_household_id
    and e.budget_id=p_budget_id and e.month=month_index and e.year=yr for update;
  if plan.id is not null and (plan.payment_date is distinct from debt_date
    or private.snowball_payment_has_reconciled_amount(plan.id,debt_date)
    or exists (select 1 from public.transactions posted where posted.household_id=p_household_id
      and posted.budget_id=p_budget_id and posted.linked_plan_id=plan.id and posted.amount<0
      and not posted.pending and posted.removed_at is null and posted.deleted_at is null)
    or jsonb_array_length(plan.sources)=0
    or exists (select 1 from jsonb_array_elements(plan.sources) e
      where e->'pendingBalanceApply' is distinct from 'true'::jsonb
        or jsonb_typeof(e->'amount') is distinct from 'number' or (e->>'amount')::numeric<=0)
    or (select sum((e->>'amount')::numeric) from jsonb_array_elements(plan.sources) e) is distinct from plan.amount
    or (select sum((e->>'payment')::numeric) from jsonb_array_elements(plan.allocations) e) is distinct from plan.amount)
  then raise exception 'The extra payment changed or has already posted'; end if;

  return plan;
end
$$;
revoke all on function private.lock_auto_bill_savings_plan(uuid,uuid,date)
  from public, anon, authenticated, service_role;

-- Callers already hold the matching transaction and decision row locks.
create function private.release_auto_bill_savings_source(s private.auto_bill_savings)
returns jsonb language plpgsql security invoker set search_path=''
as $$
declare
  plan public.extra_payments;
  target jsonb;
  amount numeric;
  new_sources jsonb;
  v_new_allocations jsonb;
begin
  plan := private.lock_auto_bill_savings_plan(s.household_id,s.budget_id,s.payment_date);
  if plan.id is distinct from s.payment_id or plan.id is null or plan.amount<s.routed_amount
    or not exists (select 1 from jsonb_array_elements(plan.sources) e
      where e->>'reviewTransactionId'=s.transaction_id and e->'autoRollover'='true'::jsonb
        and e->>'debtId'=s.debt_id and (e->>'amount')::numeric=s.routed_amount)
  then raise exception 'The original rollover is no longer available'; end if;
  select item into strict target from jsonb_array_elements(plan.allocations) item where item->>'billId'=s.debt_id;
  amount := (target->>'payment')::numeric - s.routed_amount;
  if amount is null or amount < 0 then raise exception 'The debt allocation changed'; end if;
  select coalesce(jsonb_agg(e order by pos),'[]'::jsonb) into new_sources
    from jsonb_array_elements(plan.sources) with ordinality a(e,pos)
    where e->>'reviewTransactionId' is distinct from s.transaction_id;
  select coalesce(jsonb_agg(case when e->>'billId'=s.debt_id then
      e || jsonb_build_object('payment',amount,'balanceAfter',round((e->>'balanceBefore')::numeric-amount,2),'paidOff',false)
    else e end order by pos),'[]'::jsonb) into v_new_allocations
    from jsonb_array_elements(plan.allocations) with ordinality a(e,pos)
    where e->>'billId'<>s.debt_id or amount>0;
  if coalesce((select sum((e->>'amount')::numeric) from jsonb_array_elements(new_sources) e),0) <> plan.amount-s.routed_amount
    or coalesce((select sum((e->>'payment')::numeric) from jsonb_array_elements(v_new_allocations) e),0) <> plan.amount-s.routed_amount
  then raise exception 'The other funding sources changed'; end if;

  update private.auto_bill_savings set status='released',routed_amount=0 where transaction_id=s.transaction_id;
  if plan.amount = s.routed_amount then
    delete from public.extra_payments where id=plan.id;
  else
    update public.extra_payments set amount=plan.amount-s.routed_amount,sources=new_sources,allocations=v_new_allocations
      where id=plan.id;
  end if;
  return jsonb_build_object('status','released','payment_id',plan.id,'routed_amount',0);
end
$$;
revoke all on function private.release_auto_bill_savings_source(private.auto_bill_savings)
  from public, anon, authenticated, service_role;

-- Undo of a payment is distinct from undo of its funding. A real bank
-- correction is not a user Undo, so never block the bank's service role.
create function private.guard_routed_bill_match()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  saving private.auto_bill_savings;
begin
  if tg_op='DELETE' or not new.auto_matched or
    (new.household_id,new.budget_id,new.linked_bill_id,new.review_status,new.review_resolution,
     new.amount,new.deleted_at,new.removed_at,new.pending,new.reviewed_by) is distinct from
    (old.household_id,old.budget_id,old.linked_bill_id,old.review_status,old.review_resolution,
     old.amount,old.deleted_at,old.removed_at,old.pending,old.reviewed_by)
  then
    select * into saving from private.auto_bill_savings where transaction_id=old.id and status='routed' for update;
    if found and auth.role()='service_role' then
      begin
        perform private.release_auto_bill_savings_source(saving);
      exception when others then
        -- Never unwind real posted payments or reject a genuine bank update.
        raise warning 'Pending rollover could not be removed after bank correction (%)',sqlstate;
      end;
    elsif found and auth.uid() is not null then
      raise exception 'This bill funded a snowball payment. Make the savings available before undoing the match.';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return null;
end
$$;
revoke all on function private.guard_routed_bill_match() from public, anon, authenticated, service_role;
create trigger guard_routed_bill_delete before delete on public.transactions
  for each row when (old.auto_matched) execute function private.guard_routed_bill_match();
create trigger guard_routed_bill_match after update on public.transactions
  for each row when (old.auto_matched) execute function private.guard_routed_bill_match();

-- Lock in the same order for both actions and check the saved plan against
-- the client's exact snapshot. A month with no plan uses the same advisory
-- lock as bucket routing and the household/budget/month unique index.
create function private.change_auto_bill_savings(
  p_household_id uuid, p_budget_id uuid, p_transaction_id text, p_release boolean,
  p_payment_date date, p_debt_id text, p_amount numeric, p_existing_id text,
  p_existing_amount numeric, p_existing_sources jsonb, p_existing_allocations jsonb, p_allocations jsonb
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  t public.transactions;
  s private.auto_bill_savings;
  plan public.extra_payments;
  debt public.bills;
  adjustment public.monthly_overrides;
  movement public.bill_date_moves;
  household public.household_settings;
  today date;
  debt_date date;
  original_date date;
  first_due date;
  month_index integer;
  yr integer;
  payer jsonb;
  source jsonb;
  new_sources jsonb;
  previous jsonb;
  target jsonb;
  minimum numeric;
  pending_debt numeric;
  v_payment_id text;
begin
  if auth.uid() is null or auth.role() is distinct from 'authenticated'
    or p_release is null or p_budget_id is null or private.is_household_editor(p_household_id) is not true
    or not exists (select 1 from public.budgets b where b.id = p_budget_id and b.household_id = p_household_id)
  then raise exception 'Household editor access required'; end if;
  select * into t from public.transactions x where x.id=p_transaction_id and x.household_id=p_household_id
    and x.budget_id=p_budget_id for update;
  select * into s from private.auto_bill_savings a where a.transaction_id=t.id and a.household_id=p_household_id
    and a.budget_id=p_budget_id and a.actor_id=auth.uid() for update;
  if not found or not t.auto_matched or t.pending or t.deleted_at is not null or t.removed_at is not null
    or t.linked_bill_id is distinct from s.bill_id or t.review_status is distinct from 'matched'
    or t.review_resolution is distinct from 'bill' or t.reviewed_by is distinct from auth.uid()
    or not exists (select 1 from public.transaction_reconciliations r where r.transaction_id=t.id
      and r.resolution='bill' and r.settlement='full' and r.target_id=s.bill_id
      and r.household_id=s.household_id and r.budget_id=s.budget_id and r.reviewed_by=s.actor_id
      and t.amount < 0 and r.planned_amount + t.amount = s.amount)
  then raise exception 'Refresh this bill match before changing the savings'; end if;

  if (not p_release and s.status <> 'pending') or (p_release and s.status='released') then
    return jsonb_build_object('status',s.status,'payment_id',s.payment_id,'routed_amount',s.routed_amount);
  end if;
  if p_release and s.status <> 'routed' then raise exception 'No pending rollover'; end if;
  if not p_release and p_amount=0 and p_payment_date is null and p_debt_id is null then
    update private.auto_bill_savings set status='available' where transaction_id=t.id;
    return jsonb_build_object('status','available','payment_id',null,'routed_amount',0);
  end if;

  if p_release then return private.release_auto_bill_savings_source(s); end if;
  debt_date := p_payment_date;
  plan := private.lock_auto_bill_savings_plan(p_household_id,p_budget_id,debt_date);
  yr := extract(year from debt_date);
  month_index := extract(month from debt_date)-1;

  select * into household from public.household_settings where household_id=p_household_id for share;
  if not found or household.debt_payoff_enabled is not true or household.payment_method is distinct from 'snowball'
    or not exists(select 1 from public.household_plans h where h.household_id=p_household_id and h.tier='pro')
  then raise exception 'Snowball planning is disabled'; end if;
  today := (now() at time zone coalesce(household.time_zone,'UTC'))::date;
  if p_amount is null or p_amount<=0 or p_amount>s.amount or p_amount<>round(p_amount,2)
    or debt_date<today or debt_date>=date_trunc('month',today)+interval '2 months'
    or debt_date>=date_trunc('month',s.created_at at time zone coalesce(household.time_zone,'UTC'))+interval '2 months'
    or plan.id is distinct from p_existing_id or coalesce(plan.amount,0) is distinct from p_existing_amount
    or coalesce(plan.sources,'[]'::jsonb) is distinct from p_existing_sources
    or coalesce(plan.allocations,'[]'::jsonb) is distinct from p_existing_allocations
    or exists (select 1 from public.extra_payments e cross join lateral jsonb_array_elements(e.sources) x
      where e.household_id=p_household_id and x->>'reviewTransactionId'=p_transaction_id)
  then raise exception 'Savings or plan changed. Refresh and try again'; end if;

  -- The caller supplies a safe preview, not a new cash transaction. Verify
  -- its only net change is this single debt and the approved savings amount.
  perform private.validate_bucket_snowball_allocations(p_allocations,p_amount+p_existing_amount,p_household_id,p_budget_id,debt_date);
  select * into strict debt from public.bills b where b.id=p_debt_id and b.household_id=p_household_id
    and b.budget_id=p_budget_id and b.is_debt and b.include_in_snowball is not false for update;
  select a into strict target from jsonb_array_elements(p_allocations) a where a->>'billId'=p_debt_id;
  select a into previous from jsonb_array_elements(p_existing_allocations) a where a->>'billId'=p_debt_id;
  if (select coalesce(jsonb_agg(a order by a->>'billId'),'[]'::jsonb)
        from jsonb_array_elements(p_existing_allocations) a where a->>'billId'<>p_debt_id)
    is distinct from (select coalesce(jsonb_agg(a order by a->>'billId'),'[]'::jsonb)
        from jsonb_array_elements(p_allocations) a where a->>'billId'<>p_debt_id)
    or target->>'billName' is distinct from debt.name
    or (target->>'payment')::numeric is distinct from coalesce((previous->>'payment')::numeric,0)+p_amount
    or jsonb_typeof(target->'balanceBefore') is distinct from 'number'
    or (target->>'balanceBefore')::numeric < (target->>'payment')::numeric
    or (target->>'balanceAfter')::numeric is distinct from round((target->>'balanceBefore')::numeric-(target->>'payment')::numeric,2)
    or (target->>'paidOff')::boolean is distinct from ((target->>'balanceAfter')::numeric=0)
    or coalesce((target->>'paymentDate')::date,debt_date) <> debt_date
    or (previous is not null and previous-array['payment','balanceAfter','paidOff'] is distinct from target-array['payment','balanceAfter','paidOff'])
  then raise exception 'Only the selected payment may increase by the approved amount'; end if;

  select private.forecast_account_details(p_household_id,p_budget_id,'bank:'||a.id::text,true)
    into strict payer from public.plaid_accounts a
    where a.household_id=p_household_id and a.user_id=t.user_id and a.plaid_account_id=t.plaid_account_id and a.is_active;
  if payer is null or payer->>'type' is distinct from 'checking' or exists (
    select 1 from (
      select debt.funding_account_ref ref union all select plan.funding_account_ref
      union all select t.forecast_account_ref
      union all select b.funding_account_ref from public.bills b where b.id=s.bill_id
      union all select coalesce(e->>'accountRef',e->>'fundingAccountRef') from jsonb_array_elements(plan.sources) e
    ) refs where ref is not null and (payer->'aliases' ? ref) is not true
  ) then raise exception 'The debt and bill must use the same checking account'; end if;

  if nullif(debt.start_date,'')::date>debt_date or nullif(debt.end_date,'')::date<debt_date
    or exists (select 1 from jsonb_array_elements(debt.debt_payment_pauses) pause
      where debt_date >= (pause->>'start_date')::date and debt_date < (pause->>'resume_date')::date)
    or exists (select 1 from public.pending_plan_matches m where m.household_id=p_household_id
      and m.budget_id=p_budget_id and m.target_type='bill' and m.target_id=debt.id
      and m.occurrence_date=debt_date and m.status in ('active','ready_review'))
    or exists (select 1 from public.transactions x where x.household_id=p_household_id and x.budget_id=p_budget_id
      and x.deleted_at is null and x.removed_at is null and x.amount<0
      and coalesce(x.matched_occurrence_date,x.date::date)=debt_date
      and coalesce(x.debt_applied_bill_id,x.linked_bill_id)=debt.id)
  then raise exception 'The selected debt payment is unavailable'; end if;

  -- A new plan must have a real unpaid installment. Keep an existing
  -- pending extra on its own date, never move its other funding sources.
  minimum := 0;
  if plan.id is null then
    original_date := debt_date;
    for movement in select * from public.bill_date_moves d where d.household_id=p_household_id
      and d.bill_id=debt.id and debt_date in (d.from_date::date,d.to_date::date) for share
    loop
      if movement.budget_id is distinct from p_budget_id or movement.to_date::date is distinct from debt_date
        or (to_jsonb(movement)->>'is_skipped')::boolean is true or original_date <> debt_date
      then raise exception 'The scheduled payment date changed'; end if;
      original_date := movement.from_date::date;
    end loop;
    select * into adjustment from public.monthly_overrides o where o.household_id=p_household_id
      and o.bill_id=debt.id and o.year=extract(year from original_date) and o.month=extract(month from original_date)-1 for share;
    first_due := coalesce(nullif(debt.next_payment_date,''),nullif(debt.start_date,''))::date;
    minimum := coalesce(movement.custom_amount,adjustment.planned_debt_amount,adjustment.custom_amount,debt.amount);
    if minimum <= 0 or (adjustment.id is not null and adjustment.budget_id is distinct from p_budget_id)
      or adjustment.paid_date=debt_date
      or (debt.frequency not in ('weekly','biweekly') and (
        adjustment.paid_date is not null or adjustment.actual_amount is not null or adjustment.paid_amount > 0
        or extract(day from original_date) <> least(coalesce(adjustment.custom_due_day,debt.due_day),
          extract(day from date_trunc('month',original_date)+interval '1 month - 1 day'))))
      or (debt.frequency='weekly' and coalesce(debt.day_of_week,extract(dow from first_due),0)<>extract(dow from original_date))
      or (debt.frequency='biweekly' and (first_due is null or (original_date-first_due)%14<>0))
      or (debt.frequency='yearly' and (first_due is null or original_date<first_due
        or extract(month from original_date)<>extract(month from first_due)))
      or (debt.frequency='quarterly' and (first_due is null or date_trunc('month',original_date)<date_trunc('month',first_due)
        or (extract(month from original_date)-extract(month from first_due))%3<>0))
    then raise exception 'No active installment on the proposed date'; end if;
  end if;
  -- Do not use the same outstanding principal twice across months.
  select coalesce(sum((a->>'payment')::numeric),0) into pending_debt from public.extra_payments e
    cross join lateral jsonb_array_elements(e.allocations) a
    where e.household_id=p_household_id and e.budget_id=p_budget_id and e.id is distinct from plan.id
      and a->>'billId'=debt.id and e.payment_date>=today
      and exists(select 1 from jsonb_array_elements(e.sources) x where x->'pendingBalanceApply'='true'::jsonb)
      and not private.snowball_payment_has_reconciled_amount(e.id,e.payment_date);
  if (target->>'payment')::numeric+pending_debt+minimum > debt.balance
  then raise exception 'Debt balance changed. Refresh before rolling over'; end if;

  source := jsonb_build_object('type','bill_surplus','autoRollover',true,'billId',s.bill_id,'billName',s.bill_name,
    'reviewTransactionId',s.transaction_id,'debtId',debt.id,'amount',p_amount,
    'pendingBalanceApply',true,'accountRef',payer->>'ref');
  new_sources := p_existing_sources || jsonb_build_array(source);
  v_payment_id := coalesce(plan.id,gen_random_uuid()::text);
  update private.auto_bill_savings set status='routed',payment_id=v_payment_id,
    payment_date=debt_date,debt_id=debt.id,debt_name=debt.name,routed_amount=p_amount
    where transaction_id=t.id;
  -- The general-purpose payment RPC can replace or reverse a stale plan
  -- by household/month. Here only the locked row in this budget is eligible.
  if plan.id is null then
    insert into public.extra_payments(id,user_id,household_id,budget_id,month,year,amount,allocations,
      payment_date,sources,funding_account_ref)
    values (v_payment_id,auth.uid(),p_household_id,p_budget_id,month_index,yr,p_amount,p_allocations,
      debt_date,new_sources,payer->>'ref');
  else
    update public.extra_payments set amount=plan.amount+p_amount,sources=new_sources,allocations=p_allocations
      where id=plan.id;
  end if;
  return jsonb_build_object('status','routed','payment_id',v_payment_id,'routed_amount',p_amount);
end
$$;

create function public.plan_auto_bill_savings(
  p_household_id uuid, p_budget_id uuid, p_transaction_id text, p_payment_date date,
  p_debt_id text, p_amount numeric, p_existing_id text, p_existing_amount numeric,
  p_existing_sources jsonb, p_existing_allocations jsonb, p_allocations jsonb
) returns jsonb language sql security invoker set search_path=''
as $$
  select private.change_auto_bill_savings(p_household_id,p_budget_id,p_transaction_id,false,p_payment_date,
    p_debt_id,p_amount,p_existing_id,p_existing_amount,p_existing_sources,p_existing_allocations,p_allocations)
$$;
create function public.release_auto_bill_savings(p_household_id uuid,p_budget_id uuid,p_transaction_id text)
returns jsonb language sql security invoker set search_path=''
as $$
  select private.change_auto_bill_savings(p_household_id,p_budget_id,p_transaction_id,true,
    null,null,null,null,null,null,null,null)
$$;
revoke all on function private.change_auto_bill_savings(uuid,uuid,text,boolean,date,text,numeric,text,numeric,jsonb,jsonb,jsonb),
  public.plan_auto_bill_savings(uuid,uuid,text,date,text,numeric,text,numeric,jsonb,jsonb,jsonb),
  public.release_auto_bill_savings(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.change_auto_bill_savings(uuid,uuid,text,boolean,date,text,numeric,text,numeric,jsonb,jsonb,jsonb),
  public.plan_auto_bill_savings(uuid,uuid,text,date,text,numeric,text,numeric,jsonb,jsonb,jsonb),
  public.release_auto_bill_savings(uuid,uuid,text) to authenticated;
notify pgrst, 'reload schema';
