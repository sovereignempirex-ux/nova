-- NOVA Anime Hub: Video Sources, Subtitles, Watchlist, History, Progress
-- Migration: 202611270001_anime_hub
-- Never drops or modifies existing tables.

-- ─────────────────────────────────────────────────────────────────────────────
-- anime_video_sources
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.anime_video_sources (
  id                uuid        primary key default gen_random_uuid(),
  anime_id          integer     not null,
  season_anime_id   integer,
  episode_number    integer     not null check (episode_number >= 1),
  source_type       text        not null check (source_type in ('mp4','webm','hls','youtube','vimeo','dailymotion','embed')),
  url               text        not null,
  language          text        not null default 'ja',
  quality           text,
  priority          integer     not null default 0,
  enabled           boolean     not null default true,
  verified          boolean     not null default false,
  last_checked_at   timestamptz,
  error_message     text,
  added_by          text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- anime_subtitles
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.anime_subtitles (
  id          uuid        primary key default gen_random_uuid(),
  source_id   uuid        not null references public.anime_video_sources(id) on delete cascade,
  language    text        not null,
  label       text        not null,
  url         text        not null,
  format      text        not null default 'vtt' check (format in ('vtt','srt')),
  is_default  boolean     not null default false,
  created_at  timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- user_watchlist
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.user_watchlist (
  id               uuid        primary key default gen_random_uuid(),
  user_id          text        not null,
  anime_id         integer     not null,
  status           text        not null default 'plan_to_watch'
                               check (status in ('watching','completed','plan_to_watch','dropped')),
  current_episode  integer,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (user_id, anime_id)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- user_watch_history
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.user_watch_history (
  id               uuid        primary key default gen_random_uuid(),
  user_id          text        not null,
  anime_id         integer     not null,
  season_anime_id  integer,
  episode_number   integer     not null,
  watched_at       timestamptz not null default now(),
  source_id        uuid        references public.anime_video_sources(id) on delete set null
);

-- ─────────────────────────────────────────────────────────────────────────────
-- user_episode_progress
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.user_episode_progress (
  id               uuid         primary key default gen_random_uuid(),
  user_id          text         not null,
  anime_id         integer      not null,
  season_anime_id  integer,
  episode_number   integer      not null check (episode_number >= 1),
  position_seconds numeric      not null default 0,
  duration_seconds numeric,
  completed        boolean      not null default false,
  updated_at       timestamptz  not null default now(),
  unique (user_id, anime_id, season_anime_id, episode_number)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- Indexes
-- ─────────────────────────────────────────────────────────────────────────────
create index if not exists idx_anime_video_sources_anime
  on public.anime_video_sources(anime_id, episode_number);

create index if not exists idx_anime_video_sources_season
  on public.anime_video_sources(season_anime_id, episode_number);

create index if not exists idx_anime_video_sources_enabled
  on public.anime_video_sources(anime_id) where enabled = true;

create index if not exists idx_user_watchlist_user
  on public.user_watchlist(user_id);

create index if not exists idx_user_watch_history_user
  on public.user_watch_history(user_id, anime_id);

create index if not exists idx_user_episode_progress_user
  on public.user_episode_progress(user_id, anime_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.anime_video_sources    enable row level security;
alter table public.anime_subtitles        enable row level security;
alter table public.user_watchlist         enable row level security;
alter table public.user_watch_history     enable row level security;
alter table public.user_episode_progress  enable row level security;

-- anime_video_sources policies
do $$ begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'anime_video_sources' and policyname = 'Public read enabled sources'
  ) then
    create policy "Public read enabled sources" on public.anime_video_sources
      for select using (enabled = true);
  end if;
end $$;

do $$ begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'anime_video_sources' and policyname = 'Admin manage sources'
  ) then
    create policy "Admin manage sources" on public.anime_video_sources
      for all using (
        (auth.jwt() ->> 'role') = 'admin'
        or (auth.jwt() ->> 'email') = 'sovereign.empirex@gmail.com'
      );
  end if;
end $$;

-- anime_subtitles policies
do $$ begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'anime_subtitles' and policyname = 'Public read subtitles'
  ) then
    create policy "Public read subtitles" on public.anime_subtitles
      for select using (true);
  end if;
end $$;

do $$ begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'anime_subtitles' and policyname = 'Admin manage subtitles'
  ) then
    create policy "Admin manage subtitles" on public.anime_subtitles
      for all using (
        (auth.jwt() ->> 'role') = 'admin'
        or (auth.jwt() ->> 'email') = 'sovereign.empirex@gmail.com'
      );
  end if;
end $$;

-- user_watchlist policies
do $$ begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'user_watchlist' and policyname = 'User manage own watchlist'
  ) then
    create policy "User manage own watchlist" on public.user_watchlist
      for all using (auth.uid()::text = user_id);
  end if;
end $$;

do $$ begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'user_watchlist' and policyname = 'Admin read all watchlists'
  ) then
    create policy "Admin read all watchlists" on public.user_watchlist
      for select using (
        (auth.jwt() ->> 'role') = 'admin'
        or (auth.jwt() ->> 'email') = 'sovereign.empirex@gmail.com'
      );
  end if;
end $$;

-- user_watch_history policies
do $$ begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'user_watch_history' and policyname = 'User manage own history'
  ) then
    create policy "User manage own history" on public.user_watch_history
      for all using (auth.uid()::text = user_id);
  end if;
end $$;

do $$ begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'user_watch_history' and policyname = 'Admin read all history'
  ) then
    create policy "Admin read all history" on public.user_watch_history
      for select using (
        (auth.jwt() ->> 'role') = 'admin'
        or (auth.jwt() ->> 'email') = 'sovereign.empirex@gmail.com'
      );
  end if;
end $$;

-- user_episode_progress policies
do $$ begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'user_episode_progress' and policyname = 'User manage own progress'
  ) then
    create policy "User manage own progress" on public.user_episode_progress
      for all using (auth.uid()::text = user_id);
  end if;
end $$;

do $$ begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'user_episode_progress' and policyname = 'Admin read all progress'
  ) then
    create policy "Admin read all progress" on public.user_episode_progress
      for select using (
        (auth.jwt() ->> 'role') = 'admin'
        or (auth.jwt() ->> 'email') = 'sovereign.empirex@gmail.com'
      );
  end if;
end $$;
