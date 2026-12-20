-- Store only an artwork identifier. NULL preserves the existing automatic lookup.
-- No image data, network addresses, user identifiers or additional access grants.
alter table public.bills
  add column if not exists merchant_logo_ref text
  constraint bills_merchant_logo_ref_format check (
    merchant_logo_ref is null
    or merchant_logo_ref ~ '^builtin:[a-z0-9_-]{1,48}$'
    or merchant_logo_ref ~ '^shared:[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  );

comment on column public.bills.merchant_logo_ref is
  'Display preference only. A built-in artwork key or an approved catalog ID. NULL selects automatic artwork.';

-- Extend the two field lists of the existing, invoker-rights sparse edit.
-- Retain the deployed household checks, field conflict handling and financial logic.
do $migration$
declare
  definition text := pg_get_functiondef(
    'public.update_bill_with_override_intents(text,jsonb,jsonb,jsonb)'::regprocedure
  );
  allowed text := $anchor$'funding_account_ref', 'is_subscription'$anchor$;
  assignment text := $anchor$is_subscription = case when p_patch ? 'is_subscription'$anchor$;
begin
  if position('merchant_logo_ref' in definition) > 0 then
    return;
  end if;
  if array_length(string_to_array(definition, allowed), 1) is distinct from 2
      or array_length(string_to_array(definition, assignment), 1) is distinct from 2 then
    raise exception 'Unexpected bill edit function version';
  end if;
  definition := replace(definition, allowed, allowed || $field$, 'merchant_logo_ref'$field$);
  definition := replace(definition, assignment, $field$merchant_logo_ref = case when p_patch ? 'merchant_logo_ref' then p_patch ->> 'merchant_logo_ref' else merchant_logo_ref end,
    $field$ || assignment);
  execute definition;
end
$migration$;

-- A pre-migration Undo snapshot has no logo key. For that comparison only,
-- a still-automatic bill has the same shape. Keep both snapshots unchanged
-- so the reversible-field check still sees exactly the original edit.
do $migration$
declare
  definition text := pg_get_functiondef(
    'private.recent_change_reason(private.recent_changes)'::regprocedure
  );
  comparison text := $anchor$if current_row is distinct from a then$anchor$;
  compatibility text := $body$if p_change.entity_table = 'bills'
     and not (a ? 'merchant_logo_ref')
     and current_row -> 'merchant_logo_ref' = 'null'::jsonb then
    current_row := current_row - 'merchant_logo_ref';
  end if;
  $body$;
begin
  if position(compatibility || comparison in definition) > 0 then
    return;
  end if;
  if position('merchant_logo_ref' in definition) > 0
      or array_length(string_to_array(definition, comparison), 1) is distinct from 2 then
    raise exception 'Unexpected Recent Changes comparison version';
  end if;
  execute replace(definition, comparison, compatibility || comparison);
end
$migration$;
