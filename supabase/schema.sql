-- Shooters Shoot: accounts and friends.
-- Players sign up with a name + password (the name is turned into a placeholder e-mail
-- address, so "Confirm email" must be switched off in Authentication -> Providers -> Email).

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_]{3,14}$'),
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_username_lower on public.profiles (lower(username));
alter table public.profiles enable row level security;

drop policy if exists "players can see names" on public.profiles;
create policy "players can see names" on public.profiles
  for select to authenticated using (true);
drop policy if exists "create own profile" on public.profiles;
create policy "create own profile" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
drop policy if exists "rename own profile" on public.profiles;
create policy "rename own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create table if not exists public.friendships (
  requester uuid not null references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
-- one friendship per pair, whoever asked first
create unique index if not exists friendships_pair
  on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index if not exists friendships_addressee on public.friendships (addressee);
alter table public.friendships enable row level security;

drop policy if exists "see own friendships" on public.friendships;
create policy "see own friendships" on public.friendships
  for select to authenticated using ((select auth.uid()) in (requester, addressee));
drop policy if exists "send a request" on public.friendships;
create policy "send a request" on public.friendships
  for insert to authenticated with check (requester = (select auth.uid()) and status = 'pending');
drop policy if exists "accept a request" on public.friendships;
create policy "accept a request" on public.friendships
  for update to authenticated using (addressee = (select auth.uid()))
  with check (addressee = (select auth.uid()) and status = 'accepted');
drop policy if exists "end a friendship" on public.friendships;
create policy "end a friendship" on public.friendships
  for delete to authenticated using ((select auth.uid()) in (requester, addressee));
