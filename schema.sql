-- WATT-CH SUPABASE DATABASE SETUP

create extension if not exists pgcrypto;

-- PROFILES TABLE
create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    full_name text not null default '',
    role text not null default 'user'
        check (role in ('user','admin')),
    verified boolean not null default false,
    verification jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

-- REPORTS TABLE
create table if not exists public.reports (
    id uuid primary key default gen_random_uuid(),
    report_code text not null unique,
    user_id uuid not null references auth.users(id) on delete cascade,
    user_name text not null,
    user_email text not null,
    category text not null,
    barangay text not null,
    landmark text not null,
    duration_hours numeric not null default 0
        check (duration_hours >= 0),
    details text not null default '',
    status text not null default 'Received'
        check (status in ('Received','Queued','In Progress','Restored')),
    priority text not null default 'Unassigned'
        check (priority in ('Unassigned','High','Medium','Low')),
    eta_hours numeric null
        check (eta_hours is null or eta_hours >= 0),
    sos boolean not null default false,
    created_at timestamptz not null default now()
);

-- INDEXES
create index if not exists reports_created_at_idx
on public.reports(created_at desc);

create index if not exists reports_user_id_idx
on public.reports(user_id);

-- AUTOMATIC PROFILE CREATION
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.profiles (id, full_name, role)
    values (
        new.id,
        coalesce(new.raw_user_meta_data ->> 'full_name',''),
        'user'
    )
    on conflict (id) do nothing;

    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
after insert on auth.users
for each row
execute procedure public.handle_new_user();

-- ADMIN CHECK
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.profiles p
        where p.id = (select auth.uid())
        and p.role = 'admin'
    );
$$;

grant execute on function public.is_admin() to authenticated;

-- SECURITY FIX:
-- Prevent users from changing their own role or verification status.
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is not null
       and not public.is_admin() then

        new.role := old.role;
        new.verified := old.verified;

    end if;

    return new;
end;
$$;

drop trigger if exists protect_profile_fields_trigger
on public.profiles;

create trigger protect_profile_fields_trigger
before update on public.profiles
for each row
execute procedure public.protect_profile_fields();

-- ENABLE ROW LEVEL SECURITY
alter table public.profiles enable row level security;
alter table public.reports enable row level security;

grant select, insert, update on public.reports to authenticated;
grant select, update on public.profiles to authenticated;

-- PROFILE POLICIES
drop policy if exists "Read own profile or admin"
on public.profiles;

create policy "Read own profile or admin"
on public.profiles
for select
to authenticated
using (
    id = (select auth.uid())
    or public.is_admin()
);

drop policy if exists "Update own profile"
on public.profiles;

create policy "Update own profile"
on public.profiles
for update
to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- REPORT INSERT POLICY
drop policy if exists "Users create own reports"
on public.reports;

create policy "Users create own reports"
on public.reports
for insert
to authenticated
with check (
    user_id = (select auth.uid())
    and status = 'Received'
    and priority = 'Unassigned'
    and eta_hours is null
    and user_email = ((select auth.jwt()) ->> 'email')
);

-- REPORT READ POLICY
drop policy if exists "Read own reports or admin reads all"
on public.reports;

create policy "Read own reports or admin reads all"
on public.reports
for select
to authenticated
using (
    user_id = (select auth.uid())
    or public.is_admin()
);

-- ADMIN REPORT UPDATE
drop policy if exists "Admin updates reports"
on public.reports;

create policy "Admin updates reports"
on public.reports
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- PRIVATE VERIFICATION STORAGE
insert into storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
values (
    'verification-files',
    'verification-files',
    false,
    5242880,
    array['image/jpeg','image/png','image/webp']
)
on conflict (id)
do update set
    public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- UPLOAD OWN VERIFICATION FILES
drop policy if exists "Users upload own verification files"
on storage.objects;

create policy "Users upload own verification files"
on storage.objects
for insert
to authenticated
with check (
    bucket_id = 'verification-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- READ VERIFICATION FILES
drop policy if exists "Users read own verification files and admins read all"
on storage.objects;

create policy "Users read own verification files and admins read all"
on storage.objects
for select
to authenticated
using (
    bucket_id = 'verification-files'
    and (
        (storage.foldername(name))[1] = (select auth.uid())::text
        or public.is_admin()
    )
);

-- UPDATE OWN VERIFICATION FILES
drop policy if exists "Users update own verification files"
on storage.objects;

create policy "Users update own verification files"
on storage.objects
for update
to authenticated
using (
    bucket_id = 'verification-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
    bucket_id = 'verification-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- ===== ADDED FOR WATT-CH FIXES (run this whole file again in Supabase SQL editor) =====

-- Lets the app create a missing profile for a user (needed if profile row is absent)
grant insert on public.profiles to authenticated;
drop policy if exists "Insert own profile" on public.profiles;
create policy "Insert own profile" on public.profiles
for insert to authenticated
with check (id = (select auth.uid()) and role = 'user' and verified = false);

-- Account verification: saves files info and marks the account verified
create or replace function public.submit_verification(v jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    update public.profiles
    set verification = v, verified = true
    where id = (select auth.uid());
end;
$$;
grant execute on function public.submit_verification(jsonb) to authenticated;

-- To make someone an admin (run manually, replace the email):
-- update public.profiles set role = 'admin'
-- where id = (select id from auth.users where email = 'admin@example.com');

-- Manage Reports detail page: admin notes + report history
alter table public.reports add column if not exists admin_notes text not null default '';
alter table public.reports add column if not exists history jsonb not null default '[]'::jsonb;

-- ===== FIX: verified status was being reset, so users had to verify again =====
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is not null
       and not public.is_admin() then
        new.role := old.role;
        -- only the submit_verification() function may set verified
        if coalesce(current_setting('wattch.verifying', true), '') <> 'on' then
            new.verified := old.verified;
        end if;
    end if;
    return new;
end;
$$;

create or replace function public.submit_verification(v jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform pg_catalog.set_config('wattch.verifying', 'on', true);
    update public.profiles
    set verification = v, verified = true
    where id = (select auth.uid());
end;
$$;
grant execute on function public.submit_verification(jsonb) to authenticated;

-- Mark everyone who already submitted verification as verified
update public.profiles
set verified = true
where verified = false
  and verification ->> 'submitted_at' is not null
  and verification ->> 'status' is null;

-- Real map pins: exact coordinates for reports
alter table public.reports add column if not exists lat double precision;
alter table public.reports add column if not exists lng double precision;

-- ===== STRICT VERIFICATION: users submit, an admin approves =====
create or replace function public.submit_verification(v jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    update public.profiles
    set verification = v || jsonb_build_object('status', 'pending', 'submitted_at', now()),
        verified = false
    where id = (select auth.uid())
      and verified = false;
end;
$$;
grant execute on function public.submit_verification(jsonb) to authenticated;

create or replace function public.review_verification(target uuid, approve boolean, note text default '')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_admin() then
        raise exception 'Admins only';
    end if;
    update public.profiles
    set verified = approve,
        verification = verification || jsonb_build_object(
            'status', case when approve then 'approved' else 'rejected' end,
            'review_note', coalesce(note, ''),
            'reviewed_at', now())
    where id = target;
end;
$$;
grant execute on function public.review_verification(uuid, boolean, text) to authenticated;


-- =====================================================================
-- WATT-CH NOTIFICATIONS (bell icon on the user portal)
-- Run this whole file once in Supabase > SQL Editor. Safe to run again.
--   * every OTHER user is notified when a Water / Electricity report is filed
--   * the reporter is notified when their report is resolved
--   * when an admin sets or changes the estimated time, users are told how long
-- =====================================================================
create table if not exists public.notifications (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    report_id uuid references public.reports(id) on delete cascade,
    type text not null,
    category text not null default '',
    title text not null,
    body text not null default '',
    read boolean not null default false,
    created_at timestamptz not null default now()
);

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
    check (type in ('outage','eta','resolved','restored'));

create index if not exists notifications_user_idx
on public.notifications(user_id, created_at desc);

alter table public.notifications enable row level security;

-- users may only read their own notifications and flip "read"; rows are created by the triggers below
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read) on public.notifications to authenticated;

drop policy if exists "Read own notifications" on public.notifications;
create policy "Read own notifications"
on public.notifications for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Mark own notifications read" on public.notifications;
create policy "Mark own notifications read"
on public.notifications for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

-- wording helpers
create or replace function public.outage_title(cat text, brgy text, done boolean)
returns text
language sql
immutable
set search_path = ''
as $$
    select case
        when done then 'Service Restored in ' || brgy
        when cat = 'Water' then 'Water Outage in ' || brgy
        when cat = 'Electricity' then 'Power Outage in ' || brgy
        else cat || ' Alert in ' || brgy
    end;
$$;

-- "about 3 hr(s) (around 4:00 PM today)", in Philippine time
create or replace function public.eta_text(eta numeric)
returns text
language sql
stable
set search_path = ''
as $$
    select 'about ' ||
        (case
            when eta >= 24 then regexp_replace(round(eta / 24, 1)::text, '\.0$', '') || ' day(s)'
            else regexp_replace(round(eta, 1)::text, '\.0$', '') || ' hr(s)'
        end)
        || ' (around ' || to_char(t.at, 'FMHH12:MI AM') ||
        (case
            when t.at::date = (now() at time zone 'Asia/Manila')::date then ' today'
            else ' on ' || to_char(t.at, 'Mon FMDD')
        end) || ')'
    from (select (now() + make_interval(secs => (eta * 3600)::double precision)) at time zone 'Asia/Manila' as at) t;
$$;

drop function if exists public.outage_body(text, text, numeric, boolean);
create function public.outage_body(cat text, brgy text, eta numeric, done boolean)
returns text
language sql
stable
set search_path = ''
as $$
    select case
        when done then 'The reported ' ||
            (case cat when 'Water' then 'water outage' when 'Electricity' then 'power outage' else lower(cat) end)
            || ' in ' || brgy || ' has been resolved.'
        else
            'There is a reported ' ||
            (case cat when 'Water' then 'water outage' when 'Electricity' then 'power outage' else lower(cat) end)
            || ' in ' || brgy || '. ' ||
            (case
                when eta is null then 'The estimated time to fix it will be posted soon.'
                else 'Estimated time to fix: ' || public.eta_text(eta) || '.'
            end)
    end;
$$;

-- 1) someone files a report  ->  tell every other user
create or replace function public.notify_new_outage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.category in ('Water','Electricity') and coalesce(new.sos, false) = false then
        insert into public.notifications (user_id, report_id, type, category, title, body)
        select p.id, new.id, 'outage', new.category,
               public.outage_title(new.category, new.barangay, false),
               public.outage_body(new.category, new.barangay, new.eta_hours, false)
        from public.profiles p
        where p.role = 'user' and p.id <> new.user_id;
    end if;
    return new;
end;
$$;

drop trigger if exists notify_new_outage_trigger on public.reports;
create trigger notify_new_outage_trigger
after insert on public.reports
for each row execute procedure public.notify_new_outage();

-- 2) an admin updates a report  ->  estimated time / resolved notifications
create or replace function public.notify_report_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    reporter_is_user boolean;
begin
    reporter_is_user := exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'user');

    -- a resolved report was reopened: remove the "resolved" messages
    if old.status = 'Restored' and new.status <> 'Restored' then
        delete from public.notifications where report_id = new.id and type = 'resolved';
        update public.notifications
        set type = 'outage', read = false, created_at = now(),
            title = public.outage_title(new.category, new.barangay, false),
            body = public.outage_body(new.category, new.barangay, new.eta_hours, false)
        where report_id = new.id and type = 'restored';
    end if;

    if new.status = 'Restored' then
        if old.status is distinct from 'Restored' then
            delete from public.notifications where report_id = new.id and type = 'eta';
            if reporter_is_user then
                insert into public.notifications (user_id, report_id, type, category, title, body)
                values (new.user_id, new.id, 'resolved', new.category,
                        'Your Report Has Been Resolved!',
                        'Your report (Report #' || new.report_code || ') has been resolved. Thank you for helping our community!');
            end if;
            -- everyone else's outage alert becomes "restored" and shows as new again
            update public.notifications
            set type = 'restored', read = false, created_at = now(),
                title = public.outage_title(new.category, new.barangay, true),
                body = public.outage_body(new.category, new.barangay, null, true)
            where report_id = new.id and type = 'outage';
        end if;

    elsif new.eta_hours is distinct from old.eta_hours then
        delete from public.notifications where report_id = new.id and type = 'eta';
        if reporter_is_user and new.eta_hours is not null then
            insert into public.notifications (user_id, report_id, type, category, title, body)
            values (new.user_id, new.id, 'eta', new.category,
                    'Estimated Time for Your Report',
                    'Your report (Report #' || new.report_code || ') is expected to be fixed in ' || public.eta_text(new.eta_hours) || '.');
        end if;
        -- other users: update their alert; show it as new when there is a new time
        update public.notifications
        set body = public.outage_body(new.category, new.barangay, new.eta_hours, false),
            read = case when new.eta_hours is null then read else false end,
            created_at = case when new.eta_hours is null then created_at else now() end
        where report_id = new.id and type = 'outage';
    end if;
    return new;
end;
$$;

drop trigger if exists notify_report_update_trigger on public.reports;
create trigger notify_report_update_trigger
after update on public.reports
for each row execute procedure public.notify_report_update();

-- Fire reports were removed from WATT-CH: refuse any new one
create or replace function public.block_fire_reports()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.category = 'Fire' then
        raise exception 'Fire reports are no longer accepted.';
    end if;
    return new;
end;
$$;

drop trigger if exists block_fire_reports_trigger on public.reports;
create trigger block_fire_reports_trigger
before insert on public.reports
for each row execute procedure public.block_fire_reports();

-- live updates (the app also checks every 30 seconds as a backup)
do $$
begin
    alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null;
end $$
