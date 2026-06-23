create extension if not exists pgcrypto;

create table if not exists public.soups (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  source_type text not null default 'builtin',
  difficulty text not null default '',
  mystery_type text not null default 'honkaku',
  summary text not null default '',
  tags jsonb not null default '[]'::jsonb,
  surface text not null default '',
  truth text not null default '',
  facts jsonb not null default '[]'::jsonb,
  misleads jsonb not null default '[]'::jsonb,
  hints jsonb not null default '[]'::jsonb,
  host_manual text not null default '',
  profile jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  soup_id uuid not null references public.soups(id) on delete restrict,
  status text not null default 'playing',
  completion_rate integer not null default 0,
  can_reveal boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  game_id uuid references public.games(id) on delete cascade,
  owner_player_id uuid,
  status text not null default 'waiting',
  current_job_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.room_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_token text not null,
  display_name text not null,
  role text not null default 'player',
  is_online boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_room_player_token unique(room_id, player_token)
);

create table if not exists public.messages (
  id bigserial primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  game_id uuid references public.games(id) on delete cascade,
  player_id uuid references public.room_players(id) on delete set null,
  seq integer not null,
  role text not null,
  action text not null default 'ask',
  decision text,
  content text not null,
  debug_basis text not null default '',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_messages_room_seq unique(room_id, seq)
);

create table if not exists public.ask_jobs (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.room_players(id) on delete cascade,
  question text not null,
  action text not null default 'ask',
  status text not null default 'queued',
  result jsonb not null default '{}'::jsonb,
  error text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_call_logs (
  id bigserial primary key,
  job_id uuid references public.ask_jobs(id) on delete set null,
  room_id uuid references public.rooms(id) on delete set null,
  game_id uuid references public.games(id) on delete set null,
  model text not null default '',
  status text not null default 'ok',
  latency_ms integer not null default 0,
  request_payload jsonb not null default '{}'::jsonb,
  response_payload jsonb not null default '{}'::jsonb,
  error text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ix_soups_slug on public.soups(slug);
create index if not exists ix_games_soup on public.games(soup_id);
create index if not exists ix_rooms_code on public.rooms(code);
create index if not exists ix_room_players_room_role on public.room_players(room_id, role);
create index if not exists ix_messages_room_created on public.messages(room_id, created_at);
create index if not exists ix_ask_jobs_room_status on public.ask_jobs(room_id, status);
create index if not exists ix_ai_logs_game_created on public.ai_call_logs(game_id, created_at);

alter table public.soups enable row level security;
alter table public.games enable row level security;
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.messages enable row level security;
alter table public.ask_jobs enable row level security;
alter table public.ai_call_logs enable row level security;

drop policy if exists "anon read active soups" on public.soups;
create policy "anon read active soups" on public.soups
  for select to anon using (is_active = true);

drop policy if exists "anon read rooms" on public.rooms;
create policy "anon read rooms" on public.rooms
  for select to anon using (true);

drop policy if exists "anon read room players" on public.room_players;
create policy "anon read room players" on public.room_players
  for select to anon using (true);

drop policy if exists "anon read messages" on public.messages;
create policy "anon read messages" on public.messages
  for select to anon using (true);

drop policy if exists "anon read ask jobs" on public.ask_jobs;
create policy "anon read ask jobs" on public.ask_jobs
  for select to anon using (true);

grant usage on schema public to anon;
grant select on public.soups, public.rooms, public.room_players, public.messages, public.ask_jobs to anon;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_players'
  ) then
    alter publication supabase_realtime add table public.room_players;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ask_jobs'
  ) then
    alter publication supabase_realtime add table public.ask_jobs;
  end if;
end $$;
