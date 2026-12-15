-- Race leaderboard for Sail to Banyuning (Supabase free tier).
-- The table is closed to the public: RLS is on with no policies, so browsers can only use the two
-- functions below (security definer), which validate every score and never expose player ids.

create table if not exists public.race_scores (
  course     text        not null check (course in ('lap', 'grand')),
  player_id  uuid        not null,
  name       text        not null check (char_length(name) between 1 and 16),
  time_ms    integer     not null check (time_ms > 0),
  updated_at timestamptz not null default now(),
  primary key (course, player_id)
);
create index if not exists race_scores_rank on public.race_scores (course, time_ms);

alter table public.race_scores enable row level security;
revoke all on public.race_scores from anon, authenticated;

-- Saves a finished race. Keeps each player's best time per course; the name is always updated.
-- Times faster than the boat can physically sail the course (boost all the way, cutting every gate)
-- or slower than the in-game timeout are rejected.
create or replace function public.submit_race_time(p_course text, p_player uuid, p_name text, p_time_ms integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]<>]', '', 'g')), 16);
  v_min integer := case p_course when 'lap' then 6000 when 'grand' then 15000 end;
  v_rank integer;
begin
  if v_min is null then raise exception 'unknown course'; end if;
  if p_player is null then raise exception 'missing player'; end if;
  if p_time_ms is null or p_time_ms < v_min or p_time_ms > 420000 then raise exception 'time out of range'; end if;
  if v_name = '' then v_name := 'Sailor'; end if;

  insert into public.race_scores as s (course, player_id, name, time_ms)
  values (p_course, p_player, v_name, p_time_ms)
  on conflict (course, player_id) do update
    set name = excluded.name,
        time_ms = least(s.time_ms, excluded.time_ms),
        updated_at = case when excluded.time_ms < s.time_ms then now() else s.updated_at end;

  select count(*) + 1 into v_rank
  from public.race_scores r
  where r.course = p_course
    and r.time_ms < (select time_ms from public.race_scores where course = p_course and player_id = p_player);
  return v_rank;
end;
$$;

-- Top times for a course, plus the caller's own row (me = true) even when it is outside the top.
create or replace function public.race_leaderboard(p_course text, p_player uuid default null, p_limit integer default 10)
returns table (rank bigint, name text, time_ms integer, me boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with ranked as (
    select rank() over (order by time_ms, updated_at) as rank, name, time_ms, coalesce(player_id = p_player, false) as me
    from public.race_scores
    where course = p_course
  )
  select rank, name, time_ms, me from ranked
  where rank <= least(greatest(coalesce(p_limit, 10), 1), 50) or me
  order by rank;
$$;

revoke all on function public.submit_race_time(text, uuid, text, integer) from public;
revoke all on function public.race_leaderboard(text, uuid, integer) from public;
grant execute on function public.submit_race_time(text, uuid, text, integer) to anon, authenticated;
grant execute on function public.race_leaderboard(text, uuid, integer) to anon, authenticated;
