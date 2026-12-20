-- Dayflow planner tables. Existing public.app_documents / app_indexes are left untouched.

create extension if not exists pgcrypto;

create table if not exists public.dayflow_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dayflow_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  local_id integer,
  name text not null,
  color text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists public.dayflow_task_series (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  description text,
  start_time text not null,
  end_time text,
  category_id uuid references public.dayflow_categories (id) on delete set null,
  priority text not null default 'medium',
  repeat_type text not null,
  repeat_days text,
  reminder_minutes integer,
  reminder_enabled boolean not null default true,
  start_date date not null,
  until_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dayflow_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  local_id integer,
  title text not null,
  description text,
  scheduled_date date not null,
  start_time text not null,
  end_time text,
  category_id uuid references public.dayflow_categories (id) on delete set null,
  priority text not null default 'medium',
  status text not null default 'pending',
  repeat_type text not null default 'none',
  repeat_days text,
  reminder_minutes integer,
  reminder_enabled boolean not null default true,
  series_id uuid references public.dayflow_task_series (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
);

create table if not exists public.dayflow_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  review_date date not null,
  went_well text,
  could_improve text,
  tomorrow_priority text,
  productivity_percent numeric not null default 0,
  completed_count integer not null default 0,
  missed_count integer not null default 0,
  skipped_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, review_date)
);

create table if not exists public.dayflow_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  notifications_enabled boolean not null default true,
  notify_before boolean not null default true,
  notify_at_time boolean not null default true,
  default_reminder_minutes integer not null default 15,
  start_of_day text not null default '06:00',
  end_of_day text not null default '22:00',
  week_starts_on integer not null default 1,
  theme text not null default 'system',
  display_name text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists idx_dayflow_tasks_user_date on public.dayflow_tasks (user_id, scheduled_date);
create index if not exists idx_dayflow_categories_user on public.dayflow_categories (user_id);
create index if not exists idx_dayflow_series_user on public.dayflow_task_series (user_id);

alter table public.dayflow_profiles enable row level security;
alter table public.dayflow_categories enable row level security;
alter table public.dayflow_task_series enable row level security;
alter table public.dayflow_tasks enable row level security;
alter table public.dayflow_reviews enable row level security;
alter table public.dayflow_settings enable row level security;

grant select, insert, update, delete on public.dayflow_profiles to authenticated;
grant select, insert, update, delete on public.dayflow_categories to authenticated;
grant select, insert, update, delete on public.dayflow_task_series to authenticated;
grant select, insert, update, delete on public.dayflow_tasks to authenticated;
grant select, insert, update, delete on public.dayflow_reviews to authenticated;
grant select, insert, update, delete on public.dayflow_settings to authenticated;

drop policy if exists "dayflow_profiles_own" on public.dayflow_profiles;
create policy "dayflow_profiles_own" on public.dayflow_profiles
  for all to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "dayflow_categories_own" on public.dayflow_categories;
create policy "dayflow_categories_own" on public.dayflow_categories
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "dayflow_series_own" on public.dayflow_task_series;
create policy "dayflow_series_own" on public.dayflow_task_series
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "dayflow_tasks_own" on public.dayflow_tasks;
create policy "dayflow_tasks_own" on public.dayflow_tasks
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "dayflow_reviews_own" on public.dayflow_reviews;
create policy "dayflow_reviews_own" on public.dayflow_reviews
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "dayflow_settings_own" on public.dayflow_settings;
create policy "dayflow_settings_own" on public.dayflow_settings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.handle_dayflow_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.dayflow_profiles (id, email, display_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do update set
    email = excluded.email,
    display_name = excluded.display_name,
    avatar_url = excluded.avatar_url,
    updated_at = now();

  insert into public.dayflow_settings (user_id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''))
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_dayflow_user_created on auth.users;
create trigger on_dayflow_user_created
  after insert on auth.users
  for each row execute procedure public.handle_dayflow_new_user();
