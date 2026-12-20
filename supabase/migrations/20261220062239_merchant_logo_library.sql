-- Private submissions. Only the authenticated application endpoint uses the
-- service role. The shared catalog intentionally omits account identifiers.
create table public.merchant_logo_submissions (
  id uuid primary key default gen_random_uuid(),
  submitted_by uuid not null references auth.users(id) on delete cascade,
  merchant_name text not null check (char_length(merchant_name) between 2 and 60),
  merchant_key text not null check (char_length(merchant_key) between 2 and 60),
  image_base64 text,
  status text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn','removed')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  constraint merchant_logo_image_state check (
    case when status in ('pending','approved') then
      image_base64 is not null and octet_length(image_base64) between 32 and 65536
      and image_base64 like 'iVBORw0KGgo%' and image_base64 !~ '[^A-Za-z0-9+/=]'
    else image_base64 is null end
  ),
  constraint merchant_logo_review_state check (
    case when status in ('approved','rejected','removed') then reviewed_at is not null
    else reviewed_at is null and reviewed_by is null end
  )
);

alter table public.merchant_logo_submissions enable row level security;
revoke all on table public.merchant_logo_submissions from public, anon, authenticated, service_role;
grant select, insert, update on table public.merchant_logo_submissions to service_role;

create unique index merchant_logo_one_approved
  on public.merchant_logo_submissions(merchant_key) where status = 'approved';
create unique index merchant_logo_one_pending_per_user
  on public.merchant_logo_submissions(submitted_by, merchant_key) where status = 'pending';
create index merchant_logo_submitted_time on public.merchant_logo_submissions(submitted_by, created_at desc);
create index merchant_logo_user_page on public.merchant_logo_submissions(submitted_by, id);
create index merchant_logo_status_page on public.merchant_logo_submissions(status, id);
create index merchant_logo_reviewer on public.merchant_logo_submissions(reviewed_by) where reviewed_by is not null;

create function public.guard_merchant_logo_submission()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  pending_count integer;
  daily_count integer;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then
      raise exception 'logo_review_required';
    end if;
    -- Serialize only simultaneous submissions by this contributor.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.submitted_by::text, 381));
    select count(*) filter (where status = 'pending'),
           count(*) filter (where created_at >= now() - interval '1 day')
      into pending_count, daily_count
      from public.merchant_logo_submissions
      where submitted_by = new.submitted_by and (status = 'pending' or created_at >= now() - interval '1 day');
    if pending_count >= 5 or daily_count >= 10 then
      raise exception 'logo_submission_limit';
    end if;
    return new;
  end if;

  if (new.merchant_name, new.merchant_key, new.submitted_by, new.id, new.created_at)
      is distinct from (old.merchant_name, old.merchant_key, old.submitted_by, old.id, old.created_at)
     or (new.image_base64 is not null and new.image_base64 is distinct from old.image_base64) then
    raise exception 'logo_content_immutable';
  end if;

  if new.status is distinct from old.status then
    if not ((old.status = 'pending' and new.status in ('approved','rejected','withdrawn'))
        or (old.status = 'approved' and new.status = 'removed')) then
      raise exception 'logo_review_conflict';
    end if;
    if new.status <> 'withdrawn' and not exists (
      select 1 from public.feedback_admins where user_id = new.reviewed_by
    ) then
      raise exception 'logo_admin_required';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_merchant_logo_submission() from public, anon, authenticated;
create trigger merchant_logo_guard before insert or update on public.merchant_logo_submissions
  for each row execute function public.guard_merchant_logo_submission();

notify pgrst, 'reload schema';
