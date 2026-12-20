-- Online art is display-only. The cache has no bill names, account, user or
-- household identifiers. Its IDs are never published to the shared catalog.
create table public.merchant_logo_artwork (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null unique check (fingerprint ~ '^[a-f0-9]{64}$'),
  provider_id text not null check (provider_id ~ '^(si|di)-[a-z0-9][a-z0-9_-]{0,79}$'),
  name text not null check (char_length(name) between 2 and 60),
  image_base64 text not null check (length(image_base64) between 24 and 65536
    and image_base64 ~ '^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$')
);
alter table public.merchant_logo_artwork enable row level security;
revoke all on table public.merchant_logo_artwork from public, anon, authenticated, service_role;
grant select, insert on table public.merchant_logo_artwork to service_role;

alter table public.bills
  drop constraint bills_merchant_logo_ref_format,
  add constraint bills_merchant_logo_ref_format check (
    merchant_logo_ref is null
    or merchant_logo_ref ~ '^builtin:[a-z0-9_-]{1,48}$'
    or merchant_logo_ref ~ '^(shared|online):[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  );
comment on column public.bills.merchant_logo_ref is
  'Display preference only. Built-in key, approved shared catalog ID, or explicit online artwork ID. NULL uses automatic artwork.';
