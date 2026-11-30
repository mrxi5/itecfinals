-- WATT-CH Supabase setup
-- Run this entire file in Supabase Dashboard > SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'user' check (role in ('user','admin')) ,
  verified boolean not null default false,
  verification jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  report_code text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  user_name text not null,
  user_email text not null,
  category text not null,
  barangay text not null,
  landmark text not null,
  duration_hours numeric not null default 0 check (duration_hours >= 0),
  details text not null default '',
  status text not null default 'Received' check (status in ('Received','Queued','In Progress','Restored')) ,
  priority text not null default 'Unassigned' check (priority in ('Unassigned','High','Medium','Low')) ,
  eta_hours numeric null check (eta_hours is null or eta_hours >= 0),
  sos boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists reports_created_at_idx on public.reports(created_at desc);
create index if not exists reports_user_id_idx on public.reports(user_id);

-- Create a profile automatically for every new Supabase Auth user.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name',''), 'user')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Helper used by RLS.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin');
$$;

grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.reports enable row level security;
grant select, insert, update on public.reports to authenticated;
grant select, update on public.profiles to authenticated;

drop policy if exists "Read own profile or admin" on public.profiles;
create policy "Read own profile or admin" on public.profiles for select to authenticated
using (id = (select auth.uid()) or public.is_admin());

drop policy if exists "Update own profile" on public.profiles;
create policy "Update own profile" on public.profiles for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "Users create own reports" on public.reports;
create policy "Users create own reports" on public.reports for insert to authenticated
with check (user_id = (select auth.uid()) and status = 'Received' and priority = 'Unassigned' and eta_hours is null and user_email = ((select auth.jwt()) ->> 'email'));

drop policy if exists "Read own reports or admin reads all" on public.reports;
create policy "Read own reports or admin reads all" on public.reports for select to authenticated
using (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists "Admin updates reports" on public.reports;
create policy "Admin updates reports" on public.reports for update to authenticated
using (public.is_admin()) with check (public.is_admin());

-- Private bucket for verification documents. Do NOT make this bucket public.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification-files','verification-files',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false, file_size_limit=5242880, allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "Users upload own verification files" on storage.objects;
create policy "Users upload own verification files" on storage.objects for insert to authenticated
with check (bucket_id='verification-files' and (storage.foldername(name))[1]=(select auth.uid())::text);

drop policy if exists "Users read own verification files and admins read all" on storage.objects;
create policy "Users read own verification files and admins read all" on storage.objects for select to authenticated
using (bucket_id='verification-files' and ((storage.foldername(name))[1]=(select auth.uid())::text or public.is_admin()));

drop policy if exists "Users update own verification files" on storage.objects;
create policy "Users update own verification files" on storage.objects for update to authenticated
using (bucket_id='verification-files' and (storage.foldername(name))[1]=(select auth.uid())::text)
with check (bucket_id='verification-files' and (storage.foldername(name))[1]=(select auth.uid())::text);

-- After you create your own account, promote that account to admin manually.
-- Replace the email below with your actual admin email, then run this separately:
-- update public.profiles p set role='admin'
-- from auth.users u where p.id=u.id and u.email='YOUR_ADMIN_EMAIL';
