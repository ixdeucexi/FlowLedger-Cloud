-- Standalone empty PostgreSQL fixture only.
\set ON_ERROR_STOP on
begin;
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.bills(merchant_logo_ref text constraint bills_merchant_logo_ref_format check (merchant_logo_ref is null or merchant_logo_ref ~ '^(shared|builtin):'));
insert into public.bills values (null), ('builtin:chatgpt'), ('shared:bc92e838-4faa-462e-9048-1b761c359125');
\ir ../../../supabase/migrations/20261220135801_online_logo_artwork.sql

do $test$
begin
  if not (select relrowsecurity from pg_class where oid='public.merchant_logo_artwork'::regclass)
    or has_table_privilege('authenticated', 'public.merchant_logo_artwork', 'SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('anon', 'public.merchant_logo_artwork', 'SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('service_role', 'public.merchant_logo_artwork', 'UPDATE,DELETE')
  then raise exception 'Artwork must be protected'; end if;
  raise notice 'PASS artwork restricted';
  begin
    insert into public.bills values ('online:https://untrusted.example');
    raise exception 'URL accepted';
  exception when check_violation then raise notice 'PASS URL blocked'; end;
  begin
    insert into public.merchant_logo_artwork(fingerprint,provider_id,name,image_base64)
      values (repeat('1',64),'si-verizon','Verizon','https://example.org');
    raise exception 'unexpected image allowed';
  exception when check_violation then raise notice 'PASS remote artwork blocked'; end;
end
$test$;
set local role service_role;
insert into public.merchant_logo_artwork(fingerprint,provider_id,name,image_base64)
  values (repeat('1',64),'si-verizon','Verizon','iVBORw0KGgoAAAANSUhEUg==') returning id;
reset role;
insert into public.bills select 'online:' || id::text from public.merchant_logo_artwork;
do $test$
begin
  if (select count(*) from public.bills) <> 4 then raise exception 'Unexpected bill count'; end if;
  raise notice 'PASS service insert + read, bills retain previous choices';
end
$test$;
rollback;
