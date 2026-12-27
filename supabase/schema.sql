-- Studylog Supabase / PostgreSQL Lean Schema (Free-Tier Friendly)
-- All day boundaries use IST (UTC+5:30) stored as explicit ist_date (YYYY-MM-DD).
-- Images for Discord exports are rendered strictly client-side and never stored here.

create table if not exists public.rooms (
  id text primary key check (id in ('vortyx', 'vyraxia')),
  display_name text not null,
  room_code_hash text not null,
  subjects text[] not null,
  created_at timestamptz not null default now()
);

create table if not exists public.quests (
  id uuid primary key default gen_random_uuid(),
  room_id text not null references public.rooms(id) on delete cascade,
  ist_date date not null,
  title text not null check (char_length(title) between 1 and 140),
  subject text check (subject is null or subject in ('Physics', 'Chemistry', 'Math', 'Biology')),
  tag text check (tag is null or char_length(tag) <= 32),
  completed boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_quests_room_date
  on public.quests (room_id, ist_date);

create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id text not null references public.rooms(id) on delete cascade,
  ist_date date not null,
  subject text not null check (subject in ('Physics', 'Chemistry', 'Math', 'Biology')),
  duration_seconds integer not null check (duration_seconds > 0 and duration_seconds <= 86400),
  note text check (note is null or char_length(note) <= 160),
  source text not null check (source in ('timer', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sessions_room_date
  on public.study_sessions (room_id, ist_date);

create table if not exists public.daily_rollups (
  room_id text not null references public.rooms(id) on delete cascade,
  ist_date date not null,
  total_seconds integer not null default 0,
  quests_total integer not null default 0,
  quests_completed integer not null default 0,
  subject_seconds jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (room_id, ist_date)
);

-- Enable Row Level Security (configure room-scoped policies when wiring direct Supabase Auth)
alter table public.rooms enable row level security;
alter table public.quests enable row level security;
alter table public.study_sessions enable row level security;
alter table public.daily_rollups enable row level security;
