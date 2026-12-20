-- A pending choice still has no financial effect. Only the first bank posting
-- can enable one attempt by the editor who chose the target. Normal Review
-- Center reconciliation continues to own the payment, allocations and Undo.
alter table public.pending_plan_matches
  add column auto_approval_user_id uuid,
  add column auto_approval_ready boolean not null default false;
alter table public.transactions add column auto_matched boolean not null default false;

-- Refresh the trigger's cached jsonb_populate_record(new, ...) descriptor
-- on sessions that already routed a transaction with the previous row type.
do $migration$
begin
  execute pg_get_functiondef('private.validate_forecast_account_routing()'::regprocedure);
end
$migration$;

-- Before this migration an unchanged journal snapshot has no auto_matched
-- key. Normalize only that precise comparison, never a true marker.
do $migration$
declare
  definition text;
  comparison text := $anchor$if current_row is distinct from a then$anchor$;
  compatibility text := $body$if p_change.entity_table = 'transactions'
     and not (a ? 'auto_matched')
     and current_row -> 'auto_matched' = 'false'::jsonb then
    current_row := current_row - 'auto_matched';
  end if;
  $body$;
begin
  if to_regclass('private.recent_changes') is null then return; end if;
  definition := pg_get_functiondef('private.recent_change_reason(private.recent_changes)'::regprocedure);
  if position('auto_matched' in definition) > 0
      or array_length(string_to_array(definition, comparison), 1) is distinct from 2 then
    raise exception 'Unexpected Recent Changes comparison version';
  end if;
  execute replace(definition, comparison, compatibility || comparison);
end
$migration$;

-- Neither the assignment snapshot nor the in-progress marker is writable by
-- the app or bank importer. Keep it only until review, cancellation or a
-- change to the posted payment.
create table private.pending_auto_intents (
  match_id uuid primary key references public.pending_plan_matches(id) on delete cascade,
  actor_id uuid not null,
  target_state jsonb not null,
  approving boolean not null default false
);
revoke all on private.pending_auto_intents from public, anon, authenticated, service_role;
alter table private.pending_auto_intents enable row level security;

create function private.pending_auto_target_state(m public.pending_plan_matches)
returns jsonb language plpgsql volatile security invoker set search_path = ''
as $$
declare
  state jsonb;
begin
  if m.target_type = 'bill' then
    select jsonb_build_object(
      'bill', to_jsonb(b) - array['merchant_logo_ref','last_reviewed_at','plaid_last_synced_at'],
      'override', (select to_jsonb(o) from public.monthly_overrides o
        where o.bill_id = b.id and o.household_id = b.household_id
          and o.year = extract(year from m.occurrence_date) and o.month = extract(month from m.occurrence_date)-1),
      'moves', (select jsonb_agg(to_jsonb(d) order by d.id) from public.bill_date_moves d
        where d.bill_id = b.id and d.household_id = b.household_id
          and m.occurrence_date in (d.from_date::date, d.to_date::date))
    ) into state
    from public.bills b where b.id = m.target_id and b.household_id = m.household_id
      and b.budget_id is not distinct from m.budget_id and b.name = m.target_name;
  elsif m.target_type = 'manual' then
    select to_jsonb(t) into state from public.transactions t
    where t.id = m.target_id and t.household_id = m.household_id
      and t.budget_id is not distinct from m.budget_id
      and (t.source is null or t.source = 'manual') and t.plaid_transaction_id is null
      and t.plaid_account_id is null and t.linked_income_id is null
      and coalesce(nullif(btrim(t.note),''),nullif(t.category,''),'Manual Activity') = m.target_name
      and date_trunc('month',m.occurrence_date) = date_trunc('month',m.pending_transaction_date)
      and not t.pending and t.deleted_at is null and t.removed_at is null
      and t.amount = -m.pending_amount and t.date = m.occurrence_date::text
      and t.import_hash is null and t.transfer_group_id is null and t.linked_plan_id is null
      and t.category <> 'Transfer' and t.review_status is distinct from 'matched';
  elsif m.target_type = 'bucket' then
    -- Other posted purchases may change the gross amount left. Recompute it
    -- and protect all remaining holds under the bucket lock at approval.
    select to_jsonb(g) - 'current_amount' into state from public.goals g
    where g.id = m.target_id and g.household_id = m.household_id
      and g.budget_id is not distinct from m.budget_id
      and g.name = m.target_name and m.occurrence_date = m.pending_transaction_date
      and g.goal_type = 'planned_expense' and g.closed_at is null and g.archived_at is null;
  end if;
  return state;
end
$$;

create function private.capture_pending_auto_intent(m public.pending_plan_matches, actor uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  state jsonb;
begin
  if m.status <> 'active' or actor is null or m.posted_transaction_id is not null
    or m.posted_plaid_transaction_id is not null or m.posted_amount is not null
    or nullif(btrim(m.pending_plaid_transaction_id),'') is null or m.pending_plaid_transaction_id like 'pending-hold:%'
    or m.pending_amount <= 0 or m.pending_amount <> round(m.pending_amount,2)
    or m.planned_amount >= 'Infinity'::numeric or m.planned_amount < m.pending_amount
    or (m.target_type <> 'bucket' and m.planned_amount <> m.pending_amount)
    or not exists (
      select 1 from public.plaid_transactions p join public.plaid_accounts a
        on a.id = p.plaid_account_id and a.household_id = p.household_id and a.user_id = p.user_id and a.is_active
      where p.household_id = m.household_id and p.plaid_transaction_id = m.pending_plaid_transaction_id
        and p.plaid_account_id::text = m.pending_account_id and p.transaction_date = m.pending_transaction_date
        and p.pending and p.removed_at is null and p.amount = -m.pending_amount
        and coalesce(a.currency_code,'USD') = 'USD' and coalesce(p.iso_currency_code,'USD') = 'USD'
        and lower(regexp_replace(btrim(coalesce(nullif(p.merchant_name,''),p.name)), '[[:space:]]+', ' ', 'g')) <> 'pending bank hold'
    ) then return;
  end if;
  state := private.pending_auto_target_state(m);
  if state is not null then
    insert into private.pending_auto_intents(match_id,actor_id,target_state) values(m.id,actor,state);
  end if;
end
$$;
revoke all on function private.pending_auto_target_state(public.pending_plan_matches),
  private.capture_pending_auto_intent(public.pending_plan_matches,uuid)
  from public, anon, authenticated, service_role;

-- Preserve verifiable, still-pending choices only. An earlier reassignment
-- could preserve created_by, so skip edits with an ambiguous last editor.
do $migration$
declare
  m public.pending_plan_matches;
begin
  for m in select l.* from public.pending_plan_matches l
    join public.household_members h on h.household_id = l.household_id
      and h.user_id = l.created_by and h.role in ('owner','editor')
    where l.status = 'active' and l.user_id = l.created_by
      and (l.created_at = l.updated_at or not exists (
        select 1 from public.household_members other where other.household_id = l.household_id
          and other.role in ('owner','editor') and other.user_id <> l.created_by
      ))
  loop
    perform private.capture_pending_auto_intent(m,m.created_by);
  end loop;
end
$migration$;

-- Use the actual authenticated editor, including on household reassignment.
-- A removed pending record can briefly expire before its replacement posts.
create function private.pending_auto_lifecycle()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_when = 'BEFORE' then
    new.auto_approval_user_id := null;
    new.auto_approval_ready := false;
    if tg_op = 'UPDATE' and auth.role() = 'service_role'
      and old.status in ('active','expired') and new.status = 'ready_review'
      and old.posted_transaction_id is null and old.posted_plaid_transaction_id is null and old.posted_amount is null
      and nullif(new.posted_transaction_id,'') is not null and nullif(new.posted_plaid_transaction_id,'') is not null
      and new.pending_amount = new.posted_amount
      and (new.target_type,new.target_id,new.occurrence_date,new.planned_amount)
        = (old.target_type,old.target_id,old.occurrence_date,old.planned_amount) then
      select i.actor_id into new.auto_approval_user_id from private.pending_auto_intents i where i.match_id = old.id;
      new.auto_approval_ready := new.auto_approval_user_id is not null;
    end if;
    return new;
  end if;
  if new.auto_approval_ready then return null; end if;
  if tg_op = 'UPDATE' and auth.role() = 'service_role'
    and old.status in ('active','expired') and new.status in ('active','expired')
    and new.posted_transaction_id is null and new.posted_plaid_transaction_id is null and new.posted_amount is null
    and (new.target_type,new.target_id,new.occurrence_date,new.planned_amount)
      = (old.target_type,old.target_id,old.occurrence_date,old.planned_amount) then
    return null;
  end if;
  delete from private.pending_auto_intents where match_id = new.id;
  if new.status = 'active' and auth.role() = 'authenticated' and auth.uid() is not null
    and private.is_household_editor(new.household_id) then
    perform private.capture_pending_auto_intent(new,auth.uid());
  end if;
  return null;
end
$$;
revoke all on function private.pending_auto_lifecycle() from public, anon, authenticated, service_role;
create trigger pending_auto_flags before insert or update on public.pending_plan_matches
for each row execute function private.pending_auto_lifecycle();
create trigger pending_auto_capture after insert or update on public.pending_plan_matches
for each row execute function private.pending_auto_lifecycle();

-- Create Transaction writes the manual entry, then its pending link, then
-- the chosen account. Finish that exact intent inside the existing RPC,
-- after account validation. Later edits never refresh the saved choice.
do $migration$
declare
  definition text := pg_get_functiondef(
    'private.create_pending_activity_transaction_with_account(text,text,uuid,uuid,numeric,date,text,text,text,text)'::regprocedure
  );
  assignment text := $anchor$update public.transactions set forecast_account_ref=ref where id=p_transaction_id returning * into saved;$anchor$;
  completion text := $body$
 update private.pending_auto_intents i set target_state = to_jsonb(saved)
 where i.match_id = (result->'pending_match'->>'id')::uuid and i.actor_id = auth.uid()
   and i.target_state = result->'transaction'
   and i.target_state - 'forecast_account_ref' = to_jsonb(saved) - 'forecast_account_ref'
   and saved.forecast_account_ref is distinct from (i.target_state->>'forecast_account_ref');$body$;
begin
  if array_length(string_to_array(definition, assignment), 1) is distinct from 2
    or position('result:=private.create_pending_activity_transaction(' in definition) = 0 then
    raise exception 'Unexpected pending Activity account assignment version';
  end if;
  execute replace(definition, assignment, assignment || completion);
end
$migration$;

-- Mark the same write that creates the normal review. Keep the normal audit
-- reason and allocations; a user review or an Undo cannot set this marker.
create function private.pending_auto_transaction_marker()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.auto_matched := false;
  if tg_op = 'UPDATE' and new.review_status = 'matched' then
    if old.review_status = 'matched' then
      new.auto_matched := old.auto_matched;
    elsif old.review_status = 'needs_review' then
      new.auto_matched := exists (
        select 1 from public.pending_plan_matches m
        join private.pending_auto_intents i on i.match_id = m.id
        where m.posted_transaction_id = new.id and m.household_id = new.household_id
          and m.auto_approval_ready and i.actor_id = auth.uid() and i.approving
      );
    end if;
  end if;
  return new;
end
$$;
revoke all on function private.pending_auto_transaction_marker() from public, anon, authenticated, service_role;
create trigger pending_auto_transaction_marker before insert or update of review_status,auto_matched
on public.transactions for each row execute function private.pending_auto_transaction_marker();

-- A correction to the canonical posting can arrive before the importer's
-- link update. Even a later correction back to the original amount must
-- leave the charge for review. Do not fire during reconciliation or Undo.
create function private.disarm_corrected_pending_posting()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.pending_plan_matches set auto_approval_ready = false
    where posted_transaction_id = old.id and status = 'ready_review' and auto_approval_ready;
  return null;
end
$$;
revoke all on function private.disarm_corrected_pending_posting() from public, anon, authenticated, service_role;
create trigger disarm_corrected_pending_posting after update on public.transactions
for each row when (old.review_status = 'needs_review' and new.review_status = 'needs_review'
  and (old.amount,old.date,old.pending,old.plaid_account_id,old.plaid_transaction_id,
       old.account_id,old.forecast_account_ref,old.removed_at,old.deleted_at,old.user_edited_at)
    is distinct from
      (new.amount,new.date,new.pending,new.plaid_account_id,new.plaid_transaction_id,
       new.account_id,new.forecast_account_ref,new.removed_at,new.deleted_at,new.user_edited_at))
execute function private.disarm_corrected_pending_posting();

-- Called only with the transaction and its saved match locked. Validate the
-- actual raw bank lineage even if the client already checked the pair.
create function private.try_pending_auto_match(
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
    or (m.target_type <> 'bucket' and (m.planned_amount <> m.pending_amount or p_planned_amount <> m.planned_amount))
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
    if scheduled is distinct from m.pending_amount
      or (bill.is_debt and (bill.balance < scheduled or exists (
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
    perform private.reconcile_manual_transaction(t.id,manual.id,t.date::date,m.pending_amount,'exact');
  elsif m.target_type = 'bucket' then
    perform private.reconcile_transaction(t.id,'goal',bucket.id,bucket.target_date::date,gross,
      case when gross = m.pending_amount then 'exact' else 'partial' end,null);
  else
    perform private.reconcile_transaction(t.id,'bill',bill.id,m.occurrence_date,m.pending_amount,'exact',null);
  end if;
  if not exists (select 1 from public.transactions x join public.pending_plan_matches l on l.posted_transaction_id = x.id
    where x.id = t.id and x.review_status = 'matched' and x.auto_matched and x.reviewed_by = auth.uid()
      and l.id = m.id and l.status = 'completed' and not l.auto_approval_ready) then
    raise exception 'Automatic approval did not complete';
  end if;
  return true;
end
$$;
revoke all on function private.try_pending_auto_match(public.pending_plan_matches,public.transactions,numeric)
  from public, anon, authenticated, service_role;

create function private.auto_approve_pending_match(
  p_match_id uuid, p_household_id uuid, p_budget_id uuid, p_posted_transaction_id text,
  p_target_type text, p_target_id text, p_occurrence_date date, p_amount numeric,
  p_planned_amount numeric, p_eligible boolean
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  m public.pending_plan_matches;
  t public.transactions;
  approved boolean := false;
begin
  if auth.uid() is null or auth.role() is distinct from 'authenticated'
    or private.is_household_editor(p_household_id) is not true then
    return jsonb_build_object('approved',false);
  end if;
  -- Match the lock order of review/Undo. Do not let a different editor,
  -- stale tab or unrelated transaction spend another assignment's attempt.
  select * into t from public.transactions x where x.id = p_posted_transaction_id and x.household_id = p_household_id
    and x.budget_id is not distinct from p_budget_id for update;
  select * into m from public.pending_plan_matches l where l.id = p_match_id and l.household_id = p_household_id
    and l.budget_id is not distinct from p_budget_id and l.posted_transaction_id = p_posted_transaction_id
    and l.status = 'ready_review' and l.auto_approval_ready and l.auto_approval_user_id = auth.uid()
    and l.target_type = p_target_type and l.target_id = p_target_id and l.occurrence_date = p_occurrence_date
  for update;
  if not found then return jsonb_build_object('approved',false); end if;

  -- If the fresh forecast disagrees, the target changed, or reconciliation
  -- rejects the payment, roll back financial writes and leave manual review.
  begin
    if p_eligible and p_amount = m.posted_amount and exists (
      select 1 from public.household_plans hp where hp.household_id = p_household_id and hp.tier = 'pro'
    ) then
      approved := private.try_pending_auto_match(m,t,p_planned_amount);
    end if;
  exception when others then
    approved := false;
  end;
  if not approved then
    update public.pending_plan_matches set auto_approval_ready = false where id = m.id;
  end if;
  return jsonb_build_object('approved',approved);
end
$$;

create function public.auto_approve_pending_match(
  p_match_id uuid, p_household_id uuid, p_budget_id uuid, p_posted_transaction_id text,
  p_target_type text, p_target_id text, p_occurrence_date date, p_amount numeric,
  p_planned_amount numeric, p_eligible boolean
) returns jsonb language sql security invoker set search_path = ''
as $$
  select private.auto_approve_pending_match(p_match_id,p_household_id,p_budget_id,p_posted_transaction_id,
    p_target_type,p_target_id,p_occurrence_date,p_amount,p_planned_amount,p_eligible)
$$;
revoke all on function private.auto_approve_pending_match(uuid,uuid,uuid,text,text,text,date,numeric,numeric,boolean),
  public.auto_approve_pending_match(uuid,uuid,uuid,text,text,text,date,numeric,numeric,boolean)
  from public, anon, authenticated, service_role;
grant execute on function private.auto_approve_pending_match(uuid,uuid,uuid,text,text,text,date,numeric,numeric,boolean),
  public.auto_approve_pending_match(uuid,uuid,uuid,text,text,text,date,numeric,numeric,boolean)
  to authenticated;
notify pgrst, 'reload schema';
