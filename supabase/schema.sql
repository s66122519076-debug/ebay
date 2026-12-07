-- Per-account lookup history for eBay Listing Lookup.
-- Run this once in the Supabase SQL Editor.
create table if not exists public.listing_search_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null,
  input text not null,
  title text,
  price jsonb,
  market text,
  searched_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

alter table public.listing_search_history enable row level security;

grant select, insert, update, delete on public.listing_search_history to authenticated;

drop policy if exists "Users can access their own listing history" on public.listing_search_history;
create policy "Users can access their own listing history"
  on public.listing_search_history
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
