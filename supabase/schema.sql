-- Pottery by RG: database for accounts. Paste this whole file into Supabase > SQL Editor > New query > Run.
-- Safe to run more than once.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  prefs jsonb not null default '{}'::jsonb,        -- questionnaire answers
  email_prefs jsonb not null default '{"on":false,"topics":[],"seasons":[],"at":null}'::jsonb,  -- opt-in topics only
  keep int[] not null default '{}',                -- pieces they have "kept"
  onboarded boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_codes (
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  issued_at timestamptz not null default now(),
  primary key (user_id, code)
);

alter table public.profiles enable row level security;
alter table public.user_codes enable row level security;

drop policy if exists "own profile read" on public.profiles;
drop policy if exists "own profile insert" on public.profiles;
drop policy if exists "own profile update" on public.profiles;
create policy "own profile read"   on public.profiles for select using (auth.uid() = id);
create policy "own profile insert" on public.profiles for insert with check (auth.uid() = id);
create policy "own profile update" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- Codes can be read by their owner but never written from the browser.
drop policy if exists "own codes read" on public.user_codes;
create policy "own codes read" on public.user_codes for select using (auth.uid() = user_id);

-- Create a profile row automatically when someone signs up (copies the questionnaire answers sent at sign-up).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, prefs, email_prefs, onboarded)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_user_meta_data->'prefs', '{}'::jsonb),
    coalesce(new.raw_user_meta_data->'email_prefs', '{"on":false,"topics":[],"seasons":[],"at":null}'::jsonb),
    coalesce((new.raw_user_meta_data->>'onboarded')::boolean, false)
  ) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- The only way to receive a code. The server decides who qualifies.
create or replace function public.claim_code(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare u auth.users; pr public.profiles;
begin
  select * into u from auth.users where id = auth.uid();
  if u.id is null or u.email_confirmed_at is null then raise exception 'Verify your email first'; end if;
  select * into pr from public.profiles where id = u.id;
  if p_code = 'WELCOME10' then
    insert into public.user_codes (user_id, code) values (u.id, p_code) on conflict do nothing;
  elsif p_code = 'FORYOU5' then
    if pr.prefs is null or pr.prefs = '{}'::jsonb then raise exception 'Answer the preference questions first'; end if;
    insert into public.user_codes (user_id, code) values (u.id, p_code) on conflict do nothing;
  else
    raise exception 'Unknown code';
  end if;
end $$;
revoke all on function public.claim_code(text) from public;
grant execute on function public.claim_code(text) to authenticated;

-- Lets a signed-in person delete their own account and everything attached to it.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;

-- Permissions. Newer Supabase projects do not give the signed-in role access to new tables automatically,
-- which causes "permission denied for table profiles". Row level security above still limits everyone to their own rows.
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.user_codes to authenticated;
