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
end $$;
