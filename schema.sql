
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

-- Security hardening: a signed-in user may edit their own name/verification data,
-- but cannot promote themselves to admin or approve their own verification.
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and auth.uid() = old.id and not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Only the system administrator can change account roles.';
    end if;
    if new.verified is distinct from old.verified then
      raise exception 'Only the system administrator can approve account verification.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_privileges on public.profiles;
create trigger protect_profile_privileges
before update on public.profiles
for each row execute function public.prevent_profile_privilege_escalation();

drop policy if exists "Admin updates profiles" on public.profiles;
create policy "Admin updates profiles" on public.profiles for update to authenticated
using (public.is_admin()) with check (public.is_admin());

-- Allow the SOS feature to create emergency reports with High priority while
-- keeping ordinary user-submitted reports restricted to Received/Unassigned.
drop policy if exists "Users create own reports" on public.reports;
create policy "Users create own reports" on public.reports for insert to authenticated
with check (
  user_id = (select auth.uid())
  and user_email = ((select auth.jwt()) ->> 'email')
  and (
    (sos = false and status = 'Received' and priority = 'Unassigned' and eta_hours is null)
    or
    (sos = true and category = 'Emergency SOS' and status = 'Received' and priority = 'High' and eta_hours is null)
  )
);
