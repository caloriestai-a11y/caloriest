create table if not exists public.caloriest_users (
  id text primary key,
  email text not null unique,
  salt text not null,
  password_hash text not null,
  registered_at timestamptz not null,
  last_sign_in_at timestamptz not null,
  profile jsonb not null default '{}'::jsonb
);

create table if not exists public.caloriest_sessions (
  token_hash text primary key,
  user_id text not null references public.caloriest_users(id) on delete cascade,
  expires_at timestamptz not null
);

create index if not exists caloriest_sessions_expires_at_idx
  on public.caloriest_sessions (expires_at);

alter table public.caloriest_users enable row level security;
alter table public.caloriest_sessions enable row level security;

revoke all on public.caloriest_users from anon, authenticated;
revoke all on public.caloriest_sessions from anon, authenticated;
grant all on public.caloriest_users to service_role;
grant all on public.caloriest_sessions to service_role;
